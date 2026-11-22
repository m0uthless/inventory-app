"""Rapportini dei device (spec 2026-11-22): filtri, visibilità e ricalcolo della scadenza."""
from __future__ import annotations

import uuid
from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from core.app_settings import set_settings
from core.models import InventoryStatus, InventoryType, SiteStatus
from crm.models import Customer, Site
from device.models import Device, DeviceStatus, DeviceType
from inventory.models import Inventory
from maintenance.models import IntervalUnit, MaintenanceEvent, MaintenancePlan, MaintenancePlanDevice, ScheduleType, Tech

pytestmark = pytest.mark.django_db
URL = "/api/maintenance-events/"


def _uid():
    return uuid.uuid4().hex[:6]


@pytest.fixture
def client():
    user = get_user_model().objects.create_superuser(username=f"adm_{_uid()}", email="a@example.com", password="pw")
    c = APIClient()
    c.force_authenticate(user=user)
    return c


@pytest.fixture
def w():
    set_settings({"general.vendors": "Biotron"})
    ss = SiteStatus.objects.get_or_create(key=f"ev_ss_{_uid()}", defaults={"label": "Active"})[0]
    cust = Customer.objects.create(name=f"EV_{_uid()}")
    site = Site.objects.create(customer=cust, name="Ospedale Maggiore", status=ss)
    today = timezone.localdate()
    dev = Device.objects.create(customer=cust, site=site, type=DeviceType.objects.create(name=f"RM_{_uid()}"),
                                status=DeviceStatus.objects.create(name=f"S_{_uid()}"), serial_number=f"SN-{_uid()}", vendor="Biotron")
    dplan = MaintenancePlan.objects.create(
        title="Preventiva RM", customer=cust, target="device", schedule_type=ScheduleType.INTERVAL,
        interval_unit=IntervalUnit.MONTHS, interval_value=6, next_due_date=today + timedelta(days=5),
    )
    MaintenancePlanDevice.objects.create(plan=dplan, device=dev)
    itype = InventoryType.objects.get_or_create(key=f"ev_srv_{_uid()}", defaults={"label": "Server"})[0]
    ist = InventoryStatus.objects.get_or_create(key="in_use", defaults={"label": "In use"})[0]
    iplan = MaintenancePlan.objects.create(
        title="PM Server", customer=cust, schedule_type=ScheduleType.INTERVAL,
        interval_unit=IntervalUnit.YEARS, interval_value=1, next_due_date=today + timedelta(days=10),
    )
    iplan.inventory_types.set([itype])
    inv = Inventory.objects.create(customer=cust, site=site, name="SRV-1", status=ist, type=itype)
    ev_d = MaintenanceEvent.objects.create(plan=dplan, device=dev, performed_at=today - timedelta(days=200), result="ok")
    ev_i = MaintenanceEvent.objects.create(plan=iplan, inventory=inv, performed_at=today - timedelta(days=300), result="ok")
    tech = Tech.objects.create(first_name="T", last_name="Ec", email="t@example.com")
    return {"dev": dev, "dplan": dplan, "ev_d": ev_d, "ev_i": ev_i, "today": today, "tech": tech}


def _ids(client, **params):
    return {e["id"] for e in client.get(URL, params).data["results"]}


def test_events_filter_target(client, w):
    assert _ids(client, target="device") == {w["ev_d"].id}
    assert _ids(client, target="inventory") == {w["ev_i"].id}
    assert _ids(client) == {w["ev_d"].id, w["ev_i"].id}
    assert _ids(client, device=w["dev"].id) == {w["ev_d"].id}


def test_events_hide_unfollowed_device(client, w):
    Device.objects.filter(pk=w["dev"].pk).update(vendor="")
    assert _ids(client) == {w["ev_i"].id}
    Device.objects.filter(pk=w["dev"].pk).update(vendor="Biotron")
    assert w["ev_d"].id in _ids(client)


def test_event_site_from_device(client, w):
    e = client.get(f"{URL}{w['ev_d'].id}/").data
    assert e["site_name"] == "Ospedale Maggiore" and e["site_id"] == w["dev"].site_id
    assert e["device_serial"] == w["dev"].serial_number


def test_search_by_serial(client, w):
    assert _ids(client, search=w["dev"].serial_number) == {w["ev_d"].id}


def test_register_device_event_advances_plan(client, w):
    before = w["dplan"].next_due_date
    r = client.post(URL, {"plan": w["dplan"].id, "device": w["dev"].id, "performed_at": str(w["today"]),
                          "result": "ok", "tech": w["tech"].id}, format="json")
    assert r.status_code == 201, r.data
    w["dplan"].refresh_from_db()
    assert w["dplan"].next_due_date > before


def test_stats_by_target(client, w):
    assert client.get(f"{URL}stats/", {"target": "device"}).data["total"] == 1
    assert client.get(f"{URL}stats/", {"target": "inventory"}).data["total"] == 1
    Device.objects.filter(pk=w["dev"].pk).update(vendor="")
    assert client.get(f"{URL}stats/", {"target": "device"}).data["total"] == 0
