from django import forms
from django.contrib import admin, messages
from django.template.response import TemplateResponse

from core.app_settings import vendor_list

from .models import Device, DeviceManufacturer, DeviceRispacs, DeviceStatus, DeviceType, DeviceWifi, Rispacs


@admin.register(DeviceManufacturer)
class DeviceManufacturerAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "logo", "updated_at")
    search_fields = ("name",)


@admin.register(DeviceStatus)
class DeviceStatusAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "updated_at")
    search_fields = ("name",)


@admin.register(DeviceType)
class DeviceTypeAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "dose_sr", "updated_at")
    search_fields = ("name",)
    list_filter = ("dose_sr",)


@admin.register(Rispacs)
class RispacsAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "ip", "port", "aetitle", "updated_at")
    search_fields = ("name", "ip", "aetitle")
    list_filter = ("deleted_at",)


def _vendor_choices(current: str = "") -> list[tuple[str, str]]:
    """Voci dell'elenco «Vendor» (più quella attuale se nel frattempo è uscita dall'elenco)."""
    vendors = vendor_list()
    choices = [("", "—")] + [(v, v) for v in vendors]
    if current and current not in vendors:
        choices.append((current, f"{current} (non più nell'elenco)"))
    return choices


class DeviceAdminForm(forms.ModelForm):
    vendor = forms.ChoiceField(label="Vendor", required=False)

    class Meta:
        model = Device
        fields = "__all__"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields["vendor"].choices = _vendor_choices(getattr(self.instance, "vendor", "") or "")


class VendorFilter(admin.SimpleListFilter):
    title = "vendor"
    parameter_name = "vendor"
    NONE, OUT = "__none__", "__out__"

    def lookups(self, request, model_admin):
        return [(self.NONE, "Senza vendor"), (self.OUT, "Fuori elenco")] + [(v, v) for v in vendor_list()]

    def queryset(self, request, queryset):
        v = self.value()
        if not v:
            return queryset
        if v == self.NONE:
            return queryset.filter(vendor="")
        if v == self.OUT:
            return queryset.exclude(vendor="").exclude(vendor__in=vendor_list())
        return queryset.filter(vendor=v)


def _log_vendor_change(request, device, old: str, new: str) -> None:
    """Il vendor decide cosa vede Archie: ogni cambio dall'admin va anche nell'Audit."""
    if old == new:
        return
    from audit.utils import log_event

    log_event(actor=request.user, action="update", instance=device,
              changes={"vendor": {"from": old, "to": new}}, request=request)


@admin.register(Device)
class DeviceAdmin(admin.ModelAdmin):
    form = DeviceAdminForm
    list_display = (
        "id", "customer", "vendor", "site", "type", "status", "manufacturer",
        "model", "serial_number", "inventario", "ip",
        "vlan", "wifi", "rispacs", "deleted_at", "updated_at",
    )
    list_editable = ("vendor",)
    search_fields = ("model", "serial_number", "inventario", "ip", "customer__name", "site__name")
    list_filter = (VendorFilter, "customer", "type", "status", "manufacturer", "vlan", "wifi", "rispacs", "deleted_at")
    raw_id_fields = ("customer", "site", "type", "status", "manufacturer")
    actions = ["set_vendor", "clear_vendor"]

    def get_changelist_form(self, request, **kwargs):
        kwargs.setdefault("form", DeviceAdminForm)
        return super().get_changelist_form(request, **kwargs)

    def save_model(self, request, obj, form, change):
        old = Device.objects.filter(pk=obj.pk).values_list("vendor", flat=True).first() if change else ""
        super().save_model(request, obj, form, change)
        _log_vendor_change(request, obj, old or "", obj.vendor or "")

    def _apply_vendor(self, request, queryset, vendor: str) -> int:
        n = 0
        for d in queryset:
            old = d.vendor or ""
            if old != vendor:
                Device.objects.filter(pk=d.pk).update(vendor=vendor)
                _log_vendor_change(request, d, old, vendor)
                n += 1
        return n

    @admin.action(description="Imposta vendor…")
    def set_vendor(self, request, queryset):
        if request.POST.get("apply"):
            vendor = request.POST.get("vendor", "")
            if vendor not in vendor_list():
                self.message_user(request, "Scegli un vendor dall'elenco.", messages.ERROR)
                return None
            n = self._apply_vendor(request, queryset, vendor)
            self.message_user(request, f"Vendor «{vendor}» impostato su {n} device.", messages.SUCCESS)
            return None
        return TemplateResponse(request, "admin/device/set_vendor.html", {
            **self.admin_site.each_context(request),
            "title": "Imposta vendor",
            "devices": queryset,
            "vendors": vendor_list(),
            "action_checkbox_name": admin.helpers.ACTION_CHECKBOX_NAME,
            "opts": self.model._meta,
        })

    @admin.action(description="Togli il vendor (il device sparisce da Archie)")
    def clear_vendor(self, request, queryset):
        n = self._apply_vendor(request, queryset, "")
        self.message_user(request, f"Vendor tolto da {n} device.", messages.SUCCESS)


@admin.register(DeviceRispacs)
class DeviceRispacsAdmin(admin.ModelAdmin):
    list_display = ("id", "device", "rispacs")
    list_select_related = ("device", "rispacs")
    raw_id_fields = ("device", "rispacs")


@admin.register(DeviceWifi)
class DeviceWifiAdmin(admin.ModelAdmin):
    list_display = ("id", "device", "ip", "scad_certificato")
    search_fields = ("ip",)
    raw_id_fields = ("device",)
