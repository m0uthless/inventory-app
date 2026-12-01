"""maintenance/api/plan_devices.py — device di un piano Device (spec 2026-11-22).

Endpoint: /api/maintenance-plan-devices/
  GET    list (?plan= ?device= ?customer=) · retrieve
  POST   create → aggiunge un device seguito del cliente a un piano Device
  PATCH  update → due_date_override / notes
  DELETE destroy → toglie il device dal piano (soft delete)
  POST   {id}/reset-override/

Permessi: quelli del piano (vedere = view_maintenanceplan, modificare =
change_maintenanceplan), così non servono permessi nuovi da dare ai gruppi.
"""
from __future__ import annotations

from django.db.models import F
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.permissions import SAFE_METHODS, BasePermission, IsAuthenticated
from rest_framework.response import Response

from audit.utils import log_event
from core.mixins import SoftDeleteAuditMixin
from core.soft_delete import apply_soft_delete_filters
from device.visibility import device_label, followed_devices, is_followed
from maintenance.models import MaintenancePlanDevice, PlanTarget
from maintenance.visibility import can_edit_plan, visible_plans_q
from portal.permissions import IsInternalOrPortalDedicatedApp


class PlanDevicePermission(BasePermission):
    """Lettura con view_maintenanceplan, scrittura con change_maintenanceplan."""

    def has_permission(self, request, view):
        perm = "maintenance.view_maintenanceplan" if request.method in SAFE_METHODS else "maintenance.change_maintenanceplan"
        return bool(request.user and request.user.has_perm(perm))


class MaintenancePlanDeviceSerializer(serializers.ModelSerializer):
    device_label = serializers.SerializerMethodField()
    device_serial = serializers.CharField(source="device.serial_number", read_only=True, allow_null=True)
    device_type_label = serializers.CharField(source="device.type.name", read_only=True, allow_null=True)
    reparto = serializers.CharField(source="device.reparto", read_only=True, allow_null=True)
    room = serializers.CharField(source="device.room", read_only=True, allow_null=True)
    site_id = serializers.IntegerField(source="device.site_id", read_only=True)
    site_name = serializers.SerializerMethodField()
    customer_id = serializers.IntegerField(source="plan.customer_id", read_only=True)
    plan_next_due_date = serializers.DateField(source="plan.next_due_date", read_only=True)
    plan_title = serializers.CharField(source="plan.title", read_only=True)
    plan_is_active = serializers.BooleanField(source="plan.is_active", read_only=True)
    schedule_type = serializers.CharField(source="plan.schedule_type", read_only=True)
    interval_value = serializers.IntegerField(source="plan.interval_value", read_only=True, allow_null=True)
    interval_unit = serializers.CharField(source="plan.interval_unit", read_only=True, allow_null=True)
    fixed_month = serializers.IntegerField(source="plan.fixed_month", read_only=True, allow_null=True)
    fixed_day = serializers.IntegerField(source="plan.fixed_day", read_only=True, allow_null=True)
    effective_due_date = serializers.SerializerMethodField()

    def get_device_label(self, obj) -> str:
        return device_label(obj.device)

    def get_site_name(self, obj) -> str | None:
        site = obj.device.site
        return (getattr(site, "display_name", None) or site.name) if site else None

    def get_effective_due_date(self, obj) -> str | None:
        d = obj.effective_due_date
        return d.isoformat() if d else None

    class Meta:
        model = MaintenancePlanDevice
        fields = [
            "id", "plan", "device",
            "device_label", "device_serial", "device_type_label", "reparto", "room",
            "site_id", "site_name", "customer_id", "plan_next_due_date",
            "plan_title", "plan_is_active", "schedule_type", "interval_value", "interval_unit", "fixed_month", "fixed_day",
            "due_date_override", "effective_due_date", "notes",
            "created_at", "updated_at", "deleted_at",
        ]
        read_only_fields = ["created_at", "updated_at", "deleted_at"]
        validators = []  # unicità sui record attivi controllata in validate()

    def validate(self, data):
        plan = data.get("plan") or (self.instance.plan if self.instance else None)
        device = data.get("device") or (self.instance.device if self.instance else None)
        if self.instance is not None and (
            ("plan" in data and data["plan"] != self.instance.plan) or ("device" in data and data["device"] != self.instance.device)
        ):
            raise serializers.ValidationError({"device": "Per cambiare device toglilo dal piano e aggiungi l'altro."})
        if plan is not None and plan.deleted_at is not None:
            raise serializers.ValidationError({"plan": "Il piano è nel cestino."})
        if plan is not None and plan.target != PlanTarget.DEVICE:
            raise serializers.ValidationError({"plan": "Il piano copre inventari, non device."})
        if plan is not None and device is not None:
            if not is_followed(device) or device.customer_id != plan.customer_id:
                raise serializers.ValidationError({"device": "Device non trovato per il cliente del piano."})
            qs = MaintenancePlanDevice.objects.filter(plan=plan, device=device, deleted_at__isnull=True)
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({"device": "Questo device è già nel piano."})
        return data


class MaintenancePlanDeviceViewSet(SoftDeleteAuditMixin, viewsets.ModelViewSet):
    serializer_class = MaintenancePlanDeviceSerializer
    permission_classes = [IsAuthenticated, PlanDevicePermission, IsInternalOrPortalDedicatedApp]
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_fields = ["plan", "device"]
    search_fields = ["device__serial_number", "device__model", "device__reparto", "device__room", "plan__title"]
    ordering_fields = ["due_date_override", "created_at", "updated_at"]
    ordering = ["device__site__name", "device__reparto", "device__room", "id"]

    def get_queryset(self):
        qs = (
            MaintenancePlanDevice.objects
            .filter(visible_plans_q(self.request.user, prefix="plan__"))
            .filter(device__in=followed_devices(), device__customer_id=F("plan__customer_id"))
            # I membri dei piani nel cestino non contano (scheda del device, «già in un piano»).
            .filter(plan__deleted_at__isnull=True)
            .select_related("plan", "plan__customer", "device", "device__site", "device__type", "device__manufacturer")
        )
        customer = self.request.query_params.get("customer")
        if customer:
            qs = qs.filter(plan__customer_id=customer)
        return apply_soft_delete_filters(qs, request=self.request, action_name=getattr(self, "action", ""))

    def _check_area(self, plan):
        if not can_edit_plan(self.request.user, plan):
            raise PermissionDenied("Puoi modificare solo i piani della tua area.")

    def perform_create(self, serializer):
        self._check_area(serializer.validated_data.get("plan"))
        instance = serializer.save()
        log_event(actor=self.request.user, action="create", instance=instance, request=self.request)

    def perform_update(self, serializer):
        self._check_area(serializer.instance.plan)
        instance = serializer.save()
        log_event(actor=self.request.user, action="update", instance=instance, request=self.request)

    def perform_destroy(self, instance):
        self._check_area(instance.plan)
        super().perform_destroy(instance)

    @action(detail=True, methods=["post"], url_path="reset-override")
    def reset_override(self, request, pk=None):
        obj = self.get_object()
        self._check_area(obj.plan)
        obj.due_date_override = None
        obj.save(update_fields=["due_date_override", "updated_at"])
        log_event(actor=request.user, action="update", instance=obj, request=request, changes={"due_date_override": None})
        return Response(self.get_serializer(obj).data)
