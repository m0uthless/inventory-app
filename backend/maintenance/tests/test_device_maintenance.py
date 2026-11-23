"""Manutenzione dei device (spec 2026-11-22): piani con target, rapportini su device."""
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
from maintenance.models import (
    IntervalUnit, MaintenanceEvent, MaintenancePlan, MaintenancePlanDevice, ScheduleType, Tech,
)

pytestmark = pytest.mark.django_db


def _uid():
    return uuid.uuid4().hex[:6]


@pytest.fixture
def client():
    user = get_user_model().objects.create_superuser(username=f"adm_{_uid()}", email="a@example.com", password="pw")
    c = APIClient()
    c.force_authenticate(user=user)
    return c


@pytest.fixture
def world():
    set_settings({"general.vendors": "Biotron"})
    ss = SiteStatus.objects.get_or_create(key=f"dm_ss_{_uid()}", defaults={"label": "Active"})[0]
    dstatus = DeviceStatus.objects.create(name=f"Attivo_{_uid()}")
    dtype = DeviceType.objects.create(name=f"TC_{_uid()}")
    cust = Customer.objects.create(name=f"DM_{_uid()}")
    other = Customer.objects.create(name=f"DM2_{_uid()}")
    site = Site.objects.create(customer=cust, name="HQ", status=ss)
    osite = Site.objects.create(customer=other, name="Altro", status=ss)

    def dev(vendor, customer=cust, s=site):
        return Device.objects.create(customer=customer, site=s, type=dtype, status=dstatus,
                                     serial_number=f"SN-{_uid()}", model="SOMATOM", vendor=vendor)

    followed, unfollowed, foreign = dev("Biotron"), dev(""), dev("Biotron", other, osite)
    itype = InventoryType.objects.get_or_create(key=f"dm_srv_{_uid()}", defaults={"label": "Server"})[0]
    ist = InventoryStatus.objects.get_or_create(key="in_use", defaults={"label": "In use"})[0]
    inv = Inventory.objects.create(customer=cust, site=site, name="SRV", status=ist, type=itype)
    tech = Tech.objects.create(first_name="T", last_name="Ec", email="t@example.com")
    today = timezone.localdate()

    def plan(target, types=()):
        p = MaintenancePlan.objects.create(
            title=f"P {target}", customer=cust, target=target, schedule_type=ScheduleType.INTERVAL,
            interval_unit=IntervalUnit.MONTHS, interval_value=6, next_due_date=today + timedelta(days=10),
        )
        if types:
            p.inventory_types.set(types)
        return p

    dplan, iplan = plan("device"), plan("inventory", [itype])
    MaintenancePlanDevice.objects.create(plan=dplan, device=followed)
    return {"cust": cust, "followed": followed, "unfollowed": unfollowed, "foreign": foreign, "itype": itype,
            "inv": inv, "tech": tech, "dplan": dplan, "iplan": iplan, "today": today}


def _plan_payload(w, **kw):
    data = {"customer": w["cust"].id, "title": "Nuovo", "schedule_type": "interval", "interval_unit": "months",
            "interval_value": 6, "next_due_date": str(w["today"] + timedelta(days=30))}
    data.update(kw)
    return data


def _event(w, **kw):
    data = {"plan": w["dplan"].id, "performed_at": str(w["today"]), "result": "ok", "tech": w["tech"].id}
    data.update(kw)
    return data


def test_device_plan_rejects_inventory_types(client, world):
    r = client.post("/api/maintenance-plans/", _plan_payload(world, target="device", inventory_types=[world["itype"].id]), format="json")
    assert r.status_code == 400
    assert "inventory_types" in r.data
    ok = client.post("/api/maintenance-plans/", _plan_payload(world, target="device"), format="json")
    assert ok.status_code == 201, ok.data
    assert ok.data["target"] == "device"


def test_inventory_plan_requires_types(client, world):
    r = client.post("/api/maintenance-plans/", _plan_payload(world, target="inventory", inventory_types=[]), format="json")
    assert r.status_code == 400
    assert "inventory_types" in r.data


def test_target_is_immutable(client, world):
    r = client.patch(f"/api/maintenance-plans/{world['dplan'].id}/", {"target": "inventory"}, format="json")
    assert r.status_code == 400
    assert "target" in r.data
    world["dplan"].refresh_from_db()
    assert world["dplan"].target == "device"


def test_event_requires_exactly_one_target(client, world):
    both = client.post("/api/maintenance-events/", _event(world, device=world["followed"].id, inventory=world["inv"].id), format="json")
    assert both.status_code == 400
    none = client.post("/api/maintenance-events/", _event(world), format="json")
    assert none.status_code == 400
    assert MaintenanceEvent.objects.count() == 0


def test_event_device_must_be_plan_member(client, world):
    extra = Device.objects.create(customer=world["cust"], site=world["followed"].site, type=world["followed"].type,
                                  status=world["followed"].status, serial_number="SN-X", vendor="Biotron")
    r = client.post("/api/maintenance-events/", _event(world, device=extra.id), format="json")
    assert r.status_code == 400 and "device" in r.data
    r = client.post("/api/maintenance-events/", _event(world, device=world["foreign"].id), format="json")
    assert r.status_code == 400 and "device" in r.data
    r = client.post("/api/maintenance-events/", _event(world, device=world["unfollowed"].id), format="json")
    assert r.status_code == 400 and "device" in r.data
    r = client.post("/api/maintenance-events/", _event(world, device=world["followed"].id), format="json")
    assert r.status_code == 201, r.data
    assert "SOMATOM" in r.data["device_label"]
    assert r.data["device_serial"] == world["followed"].serial_number


def test_event_target_must_match_plan(client, world):
    r = client.post("/api/maintenance-events/", _event(world, inventory=world["inv"].id), format="json")
    assert r.status_code == 400
    r = client.post("/api/maintenance-events/", _event(world, plan=world["iplan"].id, device=world["followed"].id), format="json")
    assert r.status_code == 400


def test_device_with_events_not_purgeable(world):
    from core.purge_policy import get_purge_blockers, try_purge_instance

    ev = MaintenanceEvent.objects.create(plan=world["dplan"], device=world["followed"], performed_at=world["today"], result="ok")
    dev = world["followed"]
    dev.deleted_at = timezone.now()
    dev.save()
    # Etichetta neutra: la vede anche il Portal, che non deve sapere dei rapportini di Archie.
    assert any(b["label"] == "dati collegati" for b in get_purge_blockers(dev))
    ok, _, _ = try_purge_instance(dev)
    assert ok is False
    ev.deleted_at = timezone.now()
    ev.save()
    assert get_purge_blockers(dev) == []
    ok, _, _ = try_purge_instance(dev)
    assert ok is True
