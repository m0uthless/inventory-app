"""API del tecnico per le richieste di rapporto d'intervento di un PO (spec 2026-11-24, sez. 4 e 6).

Il tecnico non ha permessi PO né di manutenzione: l'accesso è solo «assegnatario della richiesta»
(o superuser). Ogni altro caso è un 404, anche dopo una riassegnazione o un annullamento.
"""
from __future__ import annotations

import logging

from django.core.files.base import ContentFile
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import APIException, NotFound
from rest_framework.parsers import JSONParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from audit.utils import log_event
from core.media import build_action_url, protected_media_response
from device.visibility import device_label, followed_devices
from inventory.models import Inventory
from maintenance.api.signed_report import (
    Conflict, ReportFormSerializer, ReportPdfError, build_signed_report, cleanup_files,
)
from maintenance.models import MaintenanceReport
from maintenance.report_pdf import build_report_pdf
from maintenance.reports import ReportCompany
from portal.permissions import IsInternalOrPortalDedicatedApp

from . import report_requests as svc
from .models import PurchaseOrderReportRequest, PurchaseOrderReportRequestStatus

logger = logging.getLogger(__name__)

_OPEN = PurchaseOrderReportRequestStatus.OPEN
_DONE = PurchaseOrderReportRequestStatus.DONE


class PoSignedReportInputSerializer(ReportFormSerializer):
    device_text = serializers.CharField(max_length=255)
    performed_at = serializers.DateField(required=False, default=timezone.localdate)


def _inventory_label(inv) -> str:
    ident = " / ".join(p for p in (inv.hostname, inv.knumber) if p) or inv.name
    parts = [inv.type.label if inv.type_id else "", ident]
    if inv.serial_number:
        parts.append(f"S/N {inv.serial_number}")
    return " · ".join(p for p in parts if p)


def _assets(entry) -> list[dict]:
    if not entry.customer_id:
        return []
    out = []
    invs = Inventory.objects.filter(customer_id=entry.customer_id, deleted_at__isnull=True).select_related("type").order_by("name")
    out += [{"label": _inventory_label(i)} for i in invs]
    devs = followed_devices().filter(customer_id=entry.customer_id).select_related("type", "manufacturer").order_by("id")
    for d in devs:
        label = device_label(d)
        out.append({"label": f"{label} · S/N {d.serial_number}" if d.serial_number else label})
    return out


def _detail(req) -> dict:
    entry = req.entry
    return {
        "id": req.id,
        "po_number": entry.purchase_order,
        "customer_name": svc.customer_label(entry),
        "customer_address": "",
        "description": entry.description,
        "requested_at": req.created_at,
        "requested_by_name": svc.user_label(req.requested_by),
        "kind": entry.kind,
        "assets": _assets(entry),
    }


class PoReportRequestViewSet(mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    permission_classes = [IsAuthenticated, IsInternalOrPortalDedicatedApp]
    queryset = PurchaseOrderReportRequest.objects.select_related("entry", "entry__customer", "requested_by", "report")

    def _mine(self, statuses):
        qs = self.queryset.filter(status__in=statuses)
        user = self.request.user
        return qs if user.is_superuser else qs.filter(assigned_to=user)

    def get_queryset(self):
        return self._mine([_OPEN])

    def retrieve(self, request, *args, **kwargs):
        return Response(_detail(self.get_object()))

    @action(detail=False, methods=["get"], url_path="mine")
    def mine(self, request):
        qs = self.queryset.filter(status=_OPEN, assigned_to=request.user).order_by("-created_at")
        return Response([_detail(r) for r in qs])

    @action(detail=True, methods=["get"], url_path="pdf")
    def pdf(self, request, pk=None):
        req = self._mine([_DONE]).filter(pk=pk).first()
        if req is None or req.report is None or req.report.deleted_at is not None or not req.report.pdf_file:
            raise NotFound()
        name = req.report.pdf_file.name.rsplit("/", 1)[-1]
        return protected_media_response(
            file_field=req.report.pdf_file, disposition="inline", filename=name, mime_type="application/pdf",
        )

    @action(detail=True, methods=["post"], url_path="signed-report", parser_classes=[JSONParser])
    def signed_report(self, request, pk=None):
        # Una richiesta già fatta resta raggiungibile per i ritentativi con lo stesso uuid.
        req = self._mine([_OPEN, _DONE]).filter(pk=pk).first()
        if req is None:
            raise NotFound()
        ser = PoSignedReportInputSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        report, created = _create(request, req.pk, ser.validated_data)
        return Response(
            {
                "id": report.id,
                "company": report.company,
                "company_label": report.get_company_display(),
                "number": report.number,
                "pdf_url": build_action_url(
                    request=request, relative_path=f"/api/po-report-requests/{req.pk}/pdf/",
                ),
            },
            status=201 if created else 200,
        )


def _same(report, req, user) -> bool:
    return report.purchase_order_id == req.entry_id and report.created_by_id == user.id and req.report_id == report.id


def _existing(req, data, user):
    other = MaintenanceReport.objects.filter(client_uuid=data["client_uuid"]).first()
    if other is None:
        return None
    if other.deleted_at is not None or not _same(other, req, user):
        raise Conflict()
    return other


def _create(request, req_id, data):
    user = request.user
    saved_files: list = []
    try:
        with transaction.atomic():
            req = PurchaseOrderReportRequest.objects.select_for_update(of=("self",)).select_related("entry", "entry__customer").get(pk=req_id)
            existing = _existing(req, data, user)
            if existing is not None:
                return existing, False
            if req.status != _OPEN:
                raise Conflict("Il rapporto di questo PO è già stato firmato.")
            if not user.is_superuser and req.assigned_to_id != user.id:
                raise NotFound()
            entry = req.entry
            if entry.signed_reports.filter(deleted_at__isnull=True).exists():
                raise Conflict("Il PO ha già un rapportino firmato.")
            report = build_signed_report(
                data, saved_files=saved_files, purchase_order=entry, performed_at=data["performed_at"],
                customer_name=svc.customer_label(entry), customer_address="",
                device_text=data["device_text"].strip(), tech_name=svc.user_label(user), created_by=user,
            )
            pdf = build_report_pdf(report)
            report.pdf_file.save(f"rapportino_{report.company}_{report.number}.pdf", ContentFile(pdf), save=False)
            saved_files.append(report.pdf_file)
            report.save(update_fields=["pdf_file", "updated_at"])
            svc.mark_done(req, report)
            log_event(
                actor=user, action="create", instance=report, request=request,
                changes={"signed_report": {"company": report.company, "number": report.number, "po": entry.id}},
                subject=f"rapportino firmato {ReportCompany(report.company).label} n. {report.number}",
            )
    except Exception as exc:
        cleanup_files(saved_files)
        if isinstance(exc, IntegrityError):
            # Doppio invio concorrente con lo stesso client_uuid: vince il primo.
            req = PurchaseOrderReportRequest.objects.get(pk=req_id)
            existing = _existing(req, data, user)
            if existing is not None:
                return existing, False
            raise Conflict("Il PO ha già un rapportino firmato.") from exc
        if isinstance(exc, (APIException, PurchaseOrderReportRequest.DoesNotExist)):
            raise
        logger.exception("Rapportino firmato su PO: creazione fallita")
        raise ReportPdfError() from exc
    return report, True
