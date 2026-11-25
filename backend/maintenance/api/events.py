"""maintenance/api/events.py — MaintenanceEvent serializer + ViewSet."""
from __future__ import annotations

from datetime import timedelta

from django.db.models import Case, Count, IntegerField, Q, When
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.exceptions import APIException, PermissionDenied
from rest_framework.response import Response
from django_filters.rest_framework import DjangoFilterBackend

from core.permissions import CanRestoreModelPermission, CanPurgeModelPermission
from core.uploads import validate_upload
from core.media import build_action_url, protected_media_response
from core.mixins import SoftDeleteAuditMixin, CustomFieldsValidationMixin, RestoreActionMixin, PurgeActionMixin
from core.soft_delete import apply_soft_delete_filters
from core.purge_policy import try_purge_instance
from core.restore_policy import get_restore_block_reason, split_restorable
from audit.utils import log_event

from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from maintenance.visibility import can_edit_plan, visible_plans_q
from maintenance.models import MaintenanceEvent, MaintenancePlan, MaintenancePlanDevice, MaintenanceReport, PlanTarget, Tech, signed_events_q
from device.visibility import device_label, followed_devices, is_followed
from maintenance.api.helpers import consume_override, recalculate_plan_due_date
from maintenance.api.signed_report import SignedReportInputSerializer, create_signed_report


PDF_MAX_BYTES = 20 * 1024 * 1024
PDF_ALLOWED_EXTENSIONS = {"pdf"}
PDF_ALLOWED_CONTENT_TYPES = {"application/pdf"}


def _validate_pdf_contents(uploaded_file):
    try:
        uploaded_file.seek(0)
        header = uploaded_file.read(5)
        if header != b"%PDF-":
            raise serializers.ValidationError("Il file caricato non è un PDF valido.")
    finally:
        try:
            uploaded_file.seek(0)
        except Exception:
            pass


class SignedReportLocked(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "Rapportino firmato: non si modifica."
    default_code = "signed_report_locked"


def _ensure_not_signed(event) -> None:
    """Un rapportino firmato dal telefono è definitivo: nessuna modifica, nemmeno al PDF."""
    if event.signed_with_id or MaintenanceReport.objects.filter(event_id=event.pk).exists():
        raise SignedReportLocked()


class MaintenanceEventSerializer(serializers.ModelSerializer):
    # Da piano → customer
    customer_code = serializers.CharField(source="plan.customer.code", read_only=True)
    customer_name = serializers.CharField(source="plan.customer.name", read_only=True)
    customer_id = serializers.IntegerField(source="plan.customer_id", read_only=True)
    site_id = serializers.SerializerMethodField()

    # Da inventory (nullable site)
    site_name          = serializers.SerializerMethodField()
    inventory_hostname = serializers.CharField(source="inventory.hostname", read_only=True, allow_null=True)
    inventory_knumber  = serializers.CharField(source="inventory.knumber",  read_only=True, allow_null=True)
    inventory_name     = serializers.CharField(source="inventory.name",     read_only=True, allow_null=True)
    # Da device (spec 2026-11-22)
    device_label  = serializers.SerializerMethodField()
    device_serial = serializers.CharField(source="device.serial_number", read_only=True, allow_null=True)

    plan_title         = serializers.CharField(source="plan.title",            read_only=True)
    created_by_username = serializers.CharField(source="created_by.username",  read_only=True, allow_null=True)
    tech_name  = serializers.SerializerMethodField()

    def get_tech_name(self, obj):
        if obj.tech_id is None:
            return None
        return str(obj.tech)
    pdf_url    = serializers.SerializerMethodField()
    # Rapportino firmato dal telefono (spec 2026-11-23): null se l'evento non è firmato.
    report     = serializers.SerializerMethodField()
    # Campo scrivibile per il caricamento diretto del PDF durante create/update.
    # Separato da pdf_url (read-only, URL assoluto) per evitare ambiguità.
    pdf_file   = serializers.FileField(required=False, allow_null=True, write_only=False)

    def validate_pdf_file(self, value):
        return validate_upload(
            value,
            label="PDF",
            max_bytes=PDF_MAX_BYTES,
            allowed_extensions=PDF_ALLOWED_EXTENSIONS,
            allowed_content_types=PDF_ALLOWED_CONTENT_TYPES,
            strict_real_mime=False,
            content_validator=_validate_pdf_contents,
        )

    def _target(self, obj):
        return obj.inventory if obj.inventory_id else obj.device

    def get_site_id(self, obj) -> int | None:
        t = self._target(obj)
        return t.site_id if t else None

    def get_site_name(self, obj):
        t = self._target(obj)
        return t.site.name if t and t.site_id and t.site else None

    def get_device_label(self, obj) -> str | None:
        return device_label(obj.device) if obj.device_id else None

    def get_report(self, obj) -> dict | None:
        try:
            rep = obj.report
        except MaintenanceReport.DoesNotExist:
            rep = obj.signed_with  # rapportino unico per più sistemi
        if rep is None:
            return None
        return {
            "company": rep.company,
            "company_label": rep.get_company_display(),
            "number": rep.number,
            "signed_at": rep.signed_at,
            "customer_signer_name": rep.customer_signer_name,
        }

    def get_pdf_url(self, obj):
        if not obj.pdf_file:
            return None
        request = self.context.get("request")
        return build_action_url(request=request, relative_path=f"/api/maintenance-events/{obj.pk}/pdf/")

    def validate(self, attrs):
        # tech è obbligatorio per tutti i result tranne not_planned
        result = attrs.get("result", getattr(self.instance, "result", None))
        tech   = attrs.get("tech",   getattr(self.instance, "tech",   None))
        if result != "not_planned" and not tech:
            raise serializers.ValidationError({"tech": "Il tecnico è obbligatorio."})
        self._validate_target(attrs)
        return attrs

    def _validate_target(self, attrs):
        """Esattamente uno tra inventory e device, coerente col target del piano; il
        device dev'essere seguito, del cliente del piano e membro attivo (spec 2026-11-22)."""
        inst = self.instance
        plan = attrs.get("plan", getattr(inst, "plan", None))
        inventory = attrs["inventory"] if "inventory" in attrs else getattr(inst, "inventory", None)
        device = attrs["device"] if "device" in attrs else getattr(inst, "device", None)
        if bool(inventory) == bool(device):
            raise serializers.ValidationError({"inventory": "Indica l'inventario oppure il device (uno solo)."})
        if plan is None:
            return
        if plan.target == PlanTarget.DEVICE and inventory:
            raise serializers.ValidationError({"inventory": "Il piano copre device, non inventari."})
        if plan.target == PlanTarget.INVENTORY and device:
            raise serializers.ValidationError({"device": "Il piano copre inventari, non device."})
        # Su un rapportino esistente si ricontrolla il device solo se cambiano piano o device:
        # le note di un device poi tolto dal piano restano modificabili.
        unchanged = inst is not None and plan == inst.plan and device == inst.device
        if device and not unchanged:
            if not is_followed(device) or device.customer_id != plan.customer_id:
                raise serializers.ValidationError({"device": "Device non trovato per il cliente del piano."})
            if not MaintenancePlanDevice.objects.filter(plan=plan, device=device, deleted_at__isnull=True).exists():
                raise serializers.ValidationError({"device": "Il device non fa parte del piano."})

    class Meta:
        model  = MaintenanceEvent
        fields = [
            "id",
            "plan",
            "plan_title",
            "inventory",
            "inventory_name",
            "inventory_hostname",
            "inventory_knumber",
            "device",
            "device_label",
            "device_serial",
            "customer_code", "customer_id", "site_id",
            "customer_name",
            "site_name",
            "performed_at",
            "result",
            "tech",
            "tech_name",
            "created_by",
            "created_by_username",
            "notes",
            "pdf_file",
            "pdf_url",
            "report",
            "created_at",
            "updated_at",
            "deleted_at",
        ]


class MaintenanceEventViewSet(SoftDeleteAuditMixin, viewsets.ModelViewSet):
    serializer_class  = MaintenanceEventSerializer
    filter_backends   = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    parser_classes    = [MultiPartParser, FormParser, JSONParser]

    filterset_fields = ["inventory", "device", "plan", "tech", "result", "plan__customer"]
    search_fields    = [
        "notes",
        "inventory__hostname",
        "inventory__knumber",
        "inventory__serial_number",
        "device__serial_number",
        "device__model",
        "plan__title",
        "plan__customer__code",
        "plan__customer__name",
        "tech__first_name",
        "tech__last_name",
    ]
    ordering_fields  = ["performed_at", "updated_at", "created_at", "deleted_at",
                        "result", "plan__customer__name", "target_name", "plan__title", "tech__last_name", "has_pdf"]
    ordering         = ["-performed_at"]

    def get_queryset(self):
        qs = (
            MaintenanceEvent.objects
            .select_related(
                "plan",
                "plan__customer",
                "inventory",
                "inventory__site",
                "device",
                "device__site",
                "device__type",
                "device__manufacturer",
                "tech",
                "created_by",
                "report",
            )
        )

        # Visibilità per area del piano (come le issue).
        qs = qs.filter(visible_plans_q(self.request.user, prefix="plan__"))
        # Colonne ordinabili della tabella Rapportini: inventario o device, e «ha il PDF».
        qs = qs.annotate(
            target_name=Coalesce("inventory__name", "device__model"),
            has_pdf=Case(When(Q(pdf_file__isnull=True) | Q(pdf_file=""), then=0), default=1, output_field=IntegerField()),
        )
        # Device: solo quelli seguiti (spec 2026-11-22); ?target=inventory|device.
        qs = qs.filter(Q(device__isnull=True) | Q(device__in=followed_devices()))
        target = self.request.query_params.get("target")
        if target == "inventory":
            qs = qs.filter(inventory__isnull=False)
        elif target == "device":
            qs = qs.filter(device__isnull=False)

        customer = self.request.query_params.get("customer")
        if customer:
            qs = qs.filter(plan__customer_id=customer)

        # ?results=ko,partial (più esiti) · ?has_pdf=true|false
        results = [r for r in (self.request.query_params.get("results") or "").split(",") if r]
        if results:
            qs = qs.filter(result__in=results)
        signed = (self.request.query_params.get("signed") or "").lower()
        if signed in ("true", "1"):
            qs = qs.filter(signed_events_q())
        elif signed in ("false", "0"):
            qs = qs.exclude(signed_events_q())
        has_pdf = (self.request.query_params.get("has_pdf") or "").lower()
        if has_pdf in ("true", "1"):
            qs = qs.exclude(pdf_file="").exclude(pdf_file__isnull=True)
        elif has_pdf in ("false", "0"):
            qs = qs.filter(Q(pdf_file="") | Q(pdf_file__isnull=True)).exclude(result="not_planned")

        year = self.request.query_params.get("performed_at__year")
        if year and year.isdigit() and len(year) == 4:
            qs = qs.filter(performed_at__year=int(year))

        return apply_soft_delete_filters(qs, request=self.request, action_name=getattr(self, "action", ""))

    def perform_create(self, serializer):
        """Salva l'evento e ricalcola automaticamente next_due_date del piano.
        Per result=not_planned non si avanza la data: la manutenzione non è stata eseguita."""
        plan = serializer.validated_data.get("plan")
        if not can_edit_plan(self.request.user, plan):
            raise PermissionDenied("Puoi registrare rapportini solo sui piani della tua area.")
        event = serializer.save(created_by=self.request.user)
        if event.result != "not_planned":
            self._recalculate_plan_due_date(event)
        consume_override(event)
        log_event(actor=self.request.user, action="create", instance=event, request=self.request)

    def update(self, request, *args, **kwargs):
        # Prima della validazione: su un firmato la risposta è sempre 409, mai 400.
        _ensure_not_signed(self.get_object())
        return super().update(request, *args, **kwargs)

    def perform_update(self, serializer):
        _ensure_not_signed(serializer.instance)
        if not can_edit_plan(self.request.user, serializer.instance.plan) or not can_edit_plan(self.request.user, serializer.validated_data.get("plan", serializer.instance.plan)):
            raise PermissionDenied("Puoi modificare solo i rapportini dei piani della tua area.")
        event = serializer.save()
        log_event(actor=self.request.user, action="update", instance=event, request=self.request)

    def _recalculate_plan_due_date(self, event):
        recalculate_plan_due_date(event)

    @action(detail=False, methods=["post"], url_path="signed-report", parser_classes=[JSONParser])
    def signed_report(self, request):
        """Rapportino compilato e firmato dal telefono: evento + numero + PDF in un colpo solo.
        Permessi di default del viewset (add_maintenanceevent + barriera Portal/Archie)."""
        ser = SignedReportInputSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        event, created = create_signed_report(request.user, ser.validated_data, request=request)
        return Response(self.get_serializer(event).data, status=201 if created else 200)

    @action(detail=True, methods=["post"], url_path="upload-pdf",
            parser_classes=[MultiPartParser, FormParser])
    def upload_pdf(self, request, pk=None):
        """Carica o sostituisce il PDF allegato senza toccare gli altri campi."""
        event = self.get_object()
        _ensure_not_signed(event)
        pdf_file = request.FILES.get("pdf_file")
        if not pdf_file:
            return Response({"detail": "Nessun file inviato."}, status=400)
        try:
            self.get_serializer().validate_pdf_file(pdf_file)
        except serializers.ValidationError as exc:
            return Response({"pdf_file": exc.detail}, status=400)
        # Rimuovi vecchio file se presente
        if event.pdf_file:
            event.pdf_file.delete(save=False)
        event.pdf_file = pdf_file
        event.save(update_fields=["pdf_file", "updated_at"])
        log_event(actor=request.user, action="update", instance=event, request=request,
                  changes={"pdf_file": pdf_file.name})
        return Response(self.get_serializer(event).data)

    @action(detail=True, methods=["delete"], url_path="delete-pdf")
    def delete_pdf(self, request, pk=None):
        event = self.get_object()
        _ensure_not_signed(event)
        if not event.pdf_file:
            return Response({"detail": "Nessun PDF allegato."}, status=400)
        if not (request.user.is_superuser or event.created_by_id == request.user.id):
            return Response({"detail": "Non sei autorizzato a eliminare questo PDF."}, status=403)
        old_name = str(event.pdf_file)
        event.pdf_file.delete(save=True)
        log_event(actor=request.user, action="update", instance=event, request=request,
                  changes={"pdf_file": [old_name, None]})
        return Response({"detail": "PDF eliminato."})

    @action(detail=True, methods=["get"], url_path="pdf")
    def pdf(self, request, pk=None):
        event = self.get_object()
        filename = event.pdf_file.name.rsplit('/', 1)[-1] if event.pdf_file else None
        return protected_media_response(
            file_field=event.pdf_file,
            disposition="inline",
            filename=filename,
            mime_type="application/pdf",
        )

    @action(detail=True, methods=["patch"], url_path="set-not-planned")
    def set_not_planned(self, request, pk=None):
        event = self.get_object()
        _ensure_not_signed(event)
        if event.pdf_file:
            event.pdf_file.delete(save=False)
        event.result = "not_planned"
        event.tech = None
        event.pdf_file = None
        event.save(update_fields=["result", "tech", "pdf_file", "updated_at"])
        consume_override(event)
        log_event(actor=request.user, action="update", instance=event, request=request,
                  changes={"result": "not_planned"})
        return Response(self.get_serializer(event).data)

    @action(detail=True, methods=["post"], url_path="reset",
            permission_classes=[CanPurgeModelPermission])
    def reset_maintenance(self, request, pk=None):
        """Hard-delete del rapportino (+ PDF se presente).
        L'inventory torna nella lista scadenze poiché non esiste più un evento
        ok/ko/not_planned che lo esclude dal todo.
        """
        event = self.get_object()
        _ensure_not_signed(event)
        if event.pdf_file:
            event.pdf_file.delete(save=False)
        log_event(
            actor=request.user, action="delete", instance=event, request=request,
            metadata={"hard_delete": True},
            subject=f"reset maintenance event {event.id}",
        )
        event.delete()  # hard delete — rimuove definitivamente il record
        return Response(status=204)

    @action(detail=True, methods=["post"], permission_classes=[CanRestoreModelPermission])
    def restore(self, request, pk=None):
        obj = self.get_object()
        obj.deleted_at = None
        obj.save(update_fields=["deleted_at", "updated_at"])
        log_event(actor=request.user, action="restore", instance=obj, request=request)
        return Response(self.get_serializer(obj).data)

    @action(detail=False, methods=["post"], permission_classes=[CanRestoreModelPermission])
    def bulk_restore(self, request):
        payload = request.data
        ids = payload.get("ids") if isinstance(payload, dict) else payload
        if not isinstance(ids, list) or not ids:
            return Response({"detail": "ids must be a non-empty list"}, status=400)
        now = timezone.now()
        restored_ids = list(
            MaintenanceEvent.objects.filter(id__in=ids, deleted_at__isnull=False)
            .values_list("id", flat=True)
        )
        MaintenanceEvent.objects.filter(id__in=restored_ids).update(deleted_at=None, updated_at=now)
        log_event(
            actor=request.user, action="restore", instance=None,
            changes={"ids": restored_ids}, request=request,
            subject=f"bulk restore MaintenanceEvent: {restored_ids}",
        )
        return Response({"restored": restored_ids, "count": len(restored_ids)}, status=200)

    @action(detail=False, methods=["get"], url_path="stats")
    def stats(self, request):
        """Indicatori della pagina Rapportini: mese corrente, conteggi delle viste
        (KO e parziali, senza PDF, non previste) e carico per tecnico negli ultimi 90 giorni."""
        today = timezone.localdate()
        qs = (
            MaintenanceEvent.objects.filter(deleted_at__isnull=True)
            .filter(visible_plans_q(request.user, prefix="plan__"))
            .filter(Q(device__isnull=True) | Q(device__in=followed_devices()))
        )
        target = request.query_params.get("target")
        if target == "inventory":
            qs = qs.filter(inventory__isnull=False)
        elif target == "device":
            qs = qs.filter(device__isnull=False)
        customer = request.query_params.get("customer")
        if customer:
            qs = qs.filter(plan__customer_id=customer)
        month = qs.filter(performed_at__gte=today.replace(day=1))
        no_pdf = Q(pdf_file="") | Q(pdf_file__isnull=True)
        by_tech = (
            qs.filter(performed_at__gte=today - timedelta(days=90), tech__isnull=False)
            .values("tech_id", "tech__first_name", "tech__last_name")
            .annotate(n=Count("id")).order_by("-n")
        )
        return Response({
            "total": qs.count(),
            "month": month.count(),
            "month_ok": month.filter(result="ok").count(),
            "follow_up": qs.filter(result__in=("ko", "partial")).count(),
            "no_pdf": qs.filter(no_pdf).exclude(result="not_planned").count(),
            "not_planned": qs.filter(result="not_planned").count(),
            "by_tech": [{"id": r["tech_id"], "name": f"{r['tech__first_name']} {r['tech__last_name']}".strip(), "count": r["n"]} for r in by_tech],
        })
