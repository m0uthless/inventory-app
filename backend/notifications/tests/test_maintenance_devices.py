"""Job di manutenzione con i device (spec 2026-11-22): notifiche in-app e riepilogo all'ufficio."""
from __future__ import annotations

import uuid
from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.core import mail
from django.core.management import call_command
from django.utils import timezone

from core.app_settings import set_settings
from core.models import InventoryStatus, InventoryType, SiteStatus
from crm.models import Customer, Site
from device.models import Device, DeviceStatus, DeviceType
from inventory.models import Inventory
from maintenance.api.plans import row_key
from maintenance.models import IntervalUnit, MaintenancePlan, MaintenancePlanDevice, ScheduleType
from notifications.maintenance_office import send_maintenance_office_digest
from notifications.models import Notification

pytestmark = pytest.mark.django_db


def _uid():
    return uuid.uuid4().hex[:6]


@pytest.fixture
def w():
    set_settings({"general.vendors": "Biotron"})
    ss = SiteStatus.objects.get_or_create(key=f"nd_ss_{_uid()}", defaults={"label": "Active"})[0]
    cust = Customer.objects.create(name=f"ND_{_uid()}")
    site = Site.objects.create(customer=cust, name="HQ", status=ss)
    today = timezone.localdate()
    dev = Device.objects.create(customer=cust, site=site, type=DeviceType.objects.create(name="TC"),
                                status=DeviceStatus.objects.create(name=f"S_{_uid()}"), model="Aquilion",
                                serial_number="SN-777", vendor="Biotron")
    dplan = MaintenancePlan.objects.create(title="Preventiva TC", customer=cust, target="device", schedule_type=ScheduleType.INTERVAL,
                                           interval_unit=IntervalUnit.MONTHS, interval_value=6, next_due_date=today + timedelta(days=5))
    MaintenancePlanDevice.objects.create(plan=dplan, device=dev)
    # Inventario con lo stesso id numerico del device, nel piano con lo stesso id non serve:
    # basta che le chiavi dei due lati non coincidano.
    itype = InventoryType.objects.get_or_create(key=f"nd_srv_{_uid()}", defaults={"label": "Server"})[0]
    ist = InventoryStatus.objects.get_or_create(key="in_use", defaults={"label": "In use"})[0]
    iplan = MaintenancePlan.objects.create(title="PM Server", customer=cust, schedule_type=ScheduleType.INTERVAL,
                                           interval_unit=IntervalUnit.YEARS, interval_value=1, next_due_date=today + timedelta(days=5))
    iplan.inventory_types.set([itype])
    inv = Inventory.objects.create(customer=cust, site=site, name="SRV-1", status=ist, type=itype)
    return {"dev": dev, "dplan": dplan, "inv": inv, "iplan": iplan, "today": today}


def test_row_key_distinguishes_targets():
    assert row_key({"plan_id": 3, "target": "device", "device_id": 7}) == "3:d7"
    assert row_key({"plan_id": 3, "target": "inventory", "inventory_id": 7}) == "3:7"


def test_refresh_creates_device_notification(w):
    get_user_model().objects.create_user(username=f"tec_{_uid()}", password="pw", email="t@example.com")
    call_command("refresh_notifications")
    notes = {n.source_key: n for n in Notification.objects.filter(notification_type="maintenance_due")}
    dkey = f"{w['dplan'].id}:d{w['dev'].id}"
    assert dkey in notes and f"{w['iplan'].id}:{w['inv'].id}" in notes
    assert notes[dkey].title == "TC Aquilion · SN SN-777"
    assert notes[dkey].link == "/maintenance?lato=device"
    assert notes[f"{w['iplan'].id}:{w['inv'].id}"].link == "/maintenance"


def test_office_digest_includes_devices(w):
    set_settings({"maintenance.office_emails": "manutenzione@biotron.it"})
    assert send_maintenance_office_digest(w["today"]) == 1
    body = mail.outbox[0].alternatives[0][0]
    assert "TC Aquilion · SN SN-777" in body and "SRV-1" in body
