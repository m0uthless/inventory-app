"""maintenance/api/signed_report.py — rapportino firmato dal telefono (spec 2026-11-23).

`SignedReportInputSerializer` valida il corpo di `POST /api/maintenance-events/signed-report/`
(le regole dell'evento sono quelle di `MaintenanceEventSerializer`); `create_signed_report`
crea in una sola transazione evento, numero, `MaintenanceReport` con l'istantanea, PDF,
ricalcolo della scadenza e Audit. Se qualcosa fallisce non resta nulla: né righe né file.
"""
from __future__ import annotations

import base64
import binascii
import io
import logging
import uuid
import warnings

from django.core.files.base import ContentFile
from django.db import IntegrityError, transaction
from django.utils import timezone
from PIL import Image, UnidentifiedImageError
from rest_framework import serializers, status
from rest_framework.exceptions import APIException, PermissionDenied

from audit.utils import log_event
from device.visibility import device_label
from maintenance.api.helpers import consume_override, recalculate_plan_due_date
from maintenance.models import MaintenanceEvent, MaintenanceReport
from maintenance.report_pdf import build_report_pdf
from maintenance.reports import InterventionPlace, InterventionType, ReportCompany, allocate_number
from maintenance.visibility import can_edit_plan

logger = logging.getLogger(__name__)

SIGNATURE_MAX_BYTES = 300 * 1024
SIGNATURE_MAX_SIDE = 4000
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
DATA_URL_PREFIX = "data:image/png;base64,"
MAX_INSTRUMENTS = 30
MAX_SPARE_PARTS = 60
MAX_ROW_CHARS = 255
MAX_TEXT_CHARS = 10_000
EVENT_FIELDS = ("plan", "inventory", "device", "performed_at", "result", "tech")
# Un rapportino unico per più sistemi dello stesso cliente (selezione in Scadenze).
MAX_EXTRA_TARGETS = 50


class Conflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "Questo rapportino è già stato inviato da un altro utente."
    default_code = "conflict"


class ReportPdfError(APIException):
    status_code = status.HTTP_500_INTERNAL_SERVER_ERROR
    default_detail = "Impossibile generare il rapportino firmato: nulla è stato salvato, riprova."
    default_code = "report_pdf_error"


class PngSignatureField(serializers.Field):
    """Firma come data URL `data:image/png;base64,...` → byte del PNG (max 300 KB)."""

    default_error_messages = {
        "invalid": "La firma deve essere un'immagine PNG (data:image/png;base64,…).",
        "too_large": "La firma supera i 300 KB.",
        "too_big": "La firma supera i 4000 pixel di lato.",
    }

    def to_internal_value(self, data):
        if not isinstance(data, str) or not data.startswith(DATA_URL_PREFIX):
            self.fail("invalid")
        try:
            raw = base64.b64decode(data[len(DATA_URL_PREFIX):], validate=True)
        except (binascii.Error, ValueError):
            self.fail("invalid")
        if len(raw) > SIGNATURE_MAX_BYTES:
            self.fail("too_large")
        if not raw.startswith(PNG_MAGIC):
            self.fail("invalid")
        try:
            with warnings.catch_warnings():
                # Le «decompression bomb» diventano errori: 400, mai 500.
                warnings.simplefilter("error", Image.DecompressionBombWarning)
                with Image.open(io.BytesIO(raw)) as img:
                    width, height = img.size
                    if width > SIGNATURE_MAX_SIDE or height > SIGNATURE_MAX_SIDE:
                        self.fail("too_big")
                    img.verify()
        except serializers.ValidationError:
            raise
        except Exception:
            # Pillow solleva errori vari (UnidentifiedImageError, OSError, SyntaxError,
            # DecompressionBombError/Warning, …): qualunque immagine illeggibile è un 400.
            self.fail("invalid")
        return raw

    def to_representation(self, value):  # pragma: no cover - solo in ingresso
        return None


class InstrumentRowSerializer(serializers.Serializer):
    type = serializers.CharField(max_length=MAX_ROW_CHARS, allow_blank=True, required=False, default="")
    model = serializers.CharField(max_length=MAX_ROW_CHARS, allow_blank=True, required=False, default="")
    serial = serializers.CharField(max_length=MAX_ROW_CHARS, allow_blank=True, required=False, default="")


class ReportFormSerializer(serializers.Serializer):
    """Campi del modulo comuni a rapportini di manutenzione e su PO."""
    client_uuid = serializers.UUIDField()
    company = serializers.ChoiceField(choices=ReportCompany.choices)
    intervention_type = serializers.ChoiceField(choices=InterventionType.choices)
    request_text = serializers.CharField(max_length=MAX_TEXT_CHARS)
    request_date = serializers.DateField(required=False, allow_null=True, default=None)
    work_done = serializers.CharField(max_length=MAX_TEXT_CHARS)
    instruments = InstrumentRowSerializer(many=True, required=False, default=list, max_length=MAX_INSTRUMENTS)
    spare_parts = serializers.ListField(
        child=serializers.CharField(max_length=MAX_ROW_CHARS, allow_blank=True),
        required=False, default=list, max_length=MAX_SPARE_PARTS,
    )
    place = serializers.ChoiceField(choices=InterventionPlace.choices)
    place_other = serializers.CharField(max_length=255, allow_blank=True, required=False, default="")
    start_time = serializers.TimeField(required=False, allow_null=True, default=None)
    end_time = serializers.TimeField(required=False, allow_null=True, default=None)
    hours_text = serializers.CharField(max_length=64, allow_blank=True, required=False, default="")
    km = serializers.IntegerField(min_value=0, max_value=100_000, required=False, allow_null=True, default=None)
    customer_signer_name = serializers.CharField(max_length=255)
    tech_signature = PngSignatureField()
    customer_signature = PngSignatureField()

    def validate(self, attrs):
        if attrs["place"] == InterventionPlace.OTHER and not attrs["place_other"].strip():
            raise serializers.ValidationError({"place_other": "Indica il luogo dell'intervento."})
        if attrs["place"] != InterventionPlace.OTHER:
            attrs["place_other"] = ""
        attrs["instruments"] = [dict(r) for r in attrs["instruments"] if any(v.strip() for v in r.values())]
        attrs["spare_parts"] = [s for s in attrs["spare_parts"] if s.strip()]
        return attrs


class SignedReportInputSerializer(ReportFormSerializer):
    # Evento: plan, inventory|device, performed_at, tech validati da MaintenanceEventSerializer.
    result = serializers.ChoiceField(choices=[("ok", "OK"), ("ko", "KO"), ("partial", "Parziale")])
    # Altri sistemi coperti dallo stesso rapportino: [{plan, inventory|device}].
    targets = serializers.ListField(child=serializers.DictField(), required=False, default=list, max_length=MAX_EXTRA_TARGETS)

    def validate(self, attrs):
        from maintenance.api.events import MaintenanceEventSerializer

        attrs = super().validate(attrs)
        raw = self.initial_data
        event_data = {k: raw.get(k) for k in EVENT_FIELDS if raw.get(k) is not None}
        event_data["result"] = attrs["result"]
        event_data["notes"] = attrs["work_done"]
        event_ser = MaintenanceEventSerializer(data=event_data)
        event_ser.is_valid(raise_exception=True)
        event_attrs = dict(event_ser.validated_data)
        event_attrs.pop("pdf_file", None)
        event_attrs.pop("created_by", None)
        inventory = event_attrs.get("inventory")
        if inventory is not None and inventory.customer_id != event_attrs["plan"].customer_id:
            raise serializers.ValidationError({"inventory": "Inventario non trovato per il cliente del piano."})
        attrs["event"] = event_attrs
        attrs["extra_events"] = self._extra_events(attrs, event_data, event_attrs)
        return attrs

    @staticmethod
    def _extra_events(attrs, event_data, main) -> list[dict]:
        from maintenance.api.events import MaintenanceEventSerializer

        def key(a):
            return (a["plan"].id, "d" if a.get("device") else "i", (a.get("device") or a.get("inventory")).id)

        seen = {key(main)}
        out = []
        for i, t in enumerate(attrs.pop("targets", [])):
            data = {k: v for k, v in event_data.items() if k not in ("plan", "inventory", "device")}
            data.update({k: t.get(k) for k in ("plan", "inventory", "device") if t.get(k) is not None})
            ser = MaintenanceEventSerializer(data=data)
            if not ser.is_valid():
                raise serializers.ValidationError({"targets": {i: ser.errors}})
            ev = dict(ser.validated_data)
            ev.pop("pdf_file", None)
            ev.pop("created_by", None)
            if ev["plan"].customer_id != main["plan"].customer_id:
                raise serializers.ValidationError({"targets": "Un rapportino unico vale per un solo cliente."})
            inv = ev.get("inventory")
            if inv is not None and inv.customer_id != ev["plan"].customer_id:
                raise serializers.ValidationError({"targets": {i: {"inventory": "Inventario non trovato per il cliente del piano."}}})
            k = key(ev)
            if k in seen:
                raise serializers.ValidationError({"targets": "Lo stesso sistema compare due volte."})
            seen.add(k)
            out.append(ev)
        return out


def _customer_address(target) -> str:
    site = getattr(target, "site", None) if getattr(target, "site_id", None) else None
    if site is None:
        return ""
    street = ", ".join(p for p in (site.address_line1, site.city) if p)
    return "\n".join(p for p in (site.name, street) if p)


def _device_text(event: MaintenanceEvent) -> str:
    if event.inventory_id:
        inv = event.inventory
        ident = " / ".join(p for p in (inv.hostname, inv.knumber) if p) or inv.name
        parts = [inv.type.label if inv.type_id else "", ident or ""]
        serial = inv.serial_number
    else:
        dev = event.device
        maker_model = " ".join(p for p in (getattr(dev.manufacturer, "name", "") if dev.manufacturer_id else "", dev.model or "") if p)
        parts = [getattr(dev.type, "name", "") if dev.type_id else "", maker_model]
        serial = dev.serial_number
    if serial:
        parts.append(f"S/N {serial}")
    return " · ".join(p for p in parts if p) or (device_label(event.device) if event.device_id else "")


def _devices_text(events: list[MaintenanceEvent]) -> str:
    """Un sistema per riga; se stanno in siti diversi, ognuno col suo sito."""
    def site(e):
        t = e.inventory if e.inventory_id else e.device
        return t.site if getattr(t, "site_id", None) else None
    many_sites = len({getattr(site(e), "pk", None) for e in events}) > 1
    return "\n".join(
        " · ".join(p for p in (_device_text(e), (site(e).name if many_sites and site(e) else "")) if p)
        for e in events
    )


def build_signed_report(data, *, saved_files: list, **target) -> MaintenanceReport:
    """Crea il `MaintenanceReport` con firme e numero condiviso (da chiamare in una transazione).
    `target` porta event|purchase_order e i campi di istantanea; i file salvati finiscono in
    `saved_files` per la pulizia in caso di errore."""
    company = data["company"]
    stem = uuid.uuid4().hex
    report = MaintenanceReport(
        company=company, number=allocate_number(company), client_uuid=data["client_uuid"],
        intervention_type=data["intervention_type"], request_text=data["request_text"],
        request_date=data["request_date"], work_done=data["work_done"],
        instruments=data["instruments"], spare_parts=data["spare_parts"],
        place=data["place"], place_other=data["place_other"],
        start_time=data["start_time"], end_time=data["end_time"],
        hours_text=data["hours_text"], km=data["km"],
        customer_signer_name=data["customer_signer_name"].strip(),
        signed_at=timezone.now(), **target,
    )
    report.tech_signature.save(f"firma_tecnico_{stem}.png", ContentFile(data["tech_signature"]), save=False)
    saved_files.append(report.tech_signature)
    report.customer_signature.save(f"firma_cliente_{stem}.png", ContentFile(data["customer_signature"]), save=False)
    saved_files.append(report.customer_signature)
    report.save()
    return report


def cleanup_files(saved_files) -> None:
    for f in saved_files:
        try:
            f.storage.delete(f.name)
        except Exception:  # pragma: no cover - pulizia best effort
            logger.warning("Rapportino firmato: file %s non rimosso", f.name)


def _existing(client_uuid, user):
    report = (
        MaintenanceReport.objects.select_related("event")
        .filter(client_uuid=client_uuid, event__isnull=False).first()
    )
    if report is None:
        if MaintenanceReport.objects.filter(client_uuid=client_uuid).exists():
            raise Conflict()  # uuid di un rapportino su PO
        return None
    if report.created_by_id != user.id:
        raise Conflict()
    return report.event


def create_signed_report(user, data, request=None) -> tuple[MaintenanceEvent, bool]:
    """Crea evento + rapportino firmato + PDF da `data` (validated_data di
    `SignedReportInputSerializer`). Stesso `client_uuid` dello stesso utente →
    `(evento esistente, False)`; di un altro utente → 409."""
    existing = _existing(data["client_uuid"], user)
    if existing is not None:
        return existing, False

    event_attrs = data["event"]
    extra_attrs = data.get("extra_events") or []
    if not all(can_edit_plan(user, a["plan"]) for a in [event_attrs, *extra_attrs]):
        raise PermissionDenied("Puoi registrare rapportini solo sui piani della tua area.")

    saved_files: list = []
    try:
        with transaction.atomic():
            event = MaintenanceEvent.objects.create(**event_attrs, created_by=user)
            extras = [MaintenanceEvent.objects.create(**a, created_by=user) for a in extra_attrs]
            events = [event, *extras]
            report = build_signed_report(
                data, saved_files=saved_files, event=event, performed_at=event.performed_at,
                customer_name=event.plan.customer.name,
                customer_address=_customer_address(event.inventory if event.inventory_id else event.device),
                # Un sistema per riga: oltre la terza il PDF continua nel foglio aggiuntivo.
                device_text=_devices_text(events), tech_name=str(event.tech) if event.tech_id else "",
                created_by=user,
            )
            company, number = report.company, report.number

            pdf = build_report_pdf(report)
            for e in events:
                if e is not event:
                    e.signed_with = report
                e.pdf_file.save(f"rapportino_{company}_{number}.pdf", ContentFile(pdf), save=False)
                saved_files.append(e.pdf_file)
                e.save(update_fields=["pdf_file", "signed_with", "updated_at"])

            for e in events:
                recalculate_plan_due_date(e)
                consume_override(e)
                log_event(
                    actor=user, action="create", instance=e, request=request,
                    changes={"signed_report": {"company": company, "number": number, "systems": len(events)}},
                    subject=f"rapportino firmato {ReportCompany(company).label} n. {number}",
                )
    except Exception as exc:
        cleanup_files(saved_files)
        if isinstance(exc, IntegrityError):
            # Doppio invio concorrente con lo stesso client_uuid: vince il primo.
            existing = _existing(data["client_uuid"], user)
            if existing is not None:
                return existing, False
            raise
        if isinstance(exc, APIException):
            raise
        logger.exception("Rapportino firmato: creazione fallita")
        raise ReportPdfError() from exc
    return event, True
