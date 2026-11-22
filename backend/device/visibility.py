"""Device seguiti in Archie (spec 2026-11-21): vendor in elenco «Vendor» e non eliminati.

Diversamente da `device.api.archie_visible` non dipende dalla richiesta: la usano anche
i job senza utente (manutenzione dei device, spec 2026-11-22)."""
from __future__ import annotations

from core.app_settings import vendor_list


def followed_devices(qs=None):
    from device.models import Device

    qs = Device.objects.all() if qs is None else qs
    return qs.filter(vendor__in=vendor_list(), deleted_at__isnull=True)


def is_followed(device) -> bool:
    return device is not None and device.deleted_at is None and device.vendor in vendor_list()


def device_label(device) -> str:
    """«Tipo Produttore Modello», senza le parti vuote (es. «TC Siemens SOMATOM go.Top»)."""
    parts = [
        getattr(device.type, "name", "") if device.type_id else "",
        getattr(device.manufacturer, "name", "") if device.manufacturer_id else "",
        device.model or "",
    ]
    return " ".join(p for p in parts if p) or f"Device #{device.pk}"
