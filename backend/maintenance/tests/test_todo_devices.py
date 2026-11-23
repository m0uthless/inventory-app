"""Scadenze dei device (spec 2026-11-22): ?target= su todo, todo-stats, plan-stats e piani."""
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
from maintenance.api.plans import todo_rows_for_jobs
from maintenance.models import IntervalUnit, MaintenanceEvent, MaintenancePlan, MaintenancePlanDevice, ScheduleType

pytestmark = pytest.mark.django_db
TODO = "/api/maintenance-plans/todo/"
STATS = "/api/maintenance-plans/todo-stats/"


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
    ss = SiteStatus.objects.get_or_create(key=f"td_ss_{_uid()}", defaults={"label": "Active"})[0]
    cust = Customer.objects.create(name=f"TD_{_uid()}")
    site = Site.objects.create(customer=cust, name="HQ", status=ss)
    today = timezone.localdate()
    dstatus, dtype = DeviceStatus.objects.create(name=f"S_{_uid()}"), DeviceType.objects.create(name=f"TC_{_uid()}")

    def dev(sn):
        return Device.objects.create(customer=cust, site=site, type=dtype, status=dstatus, serial_number=sn,
                                     model="Aquilion", vendor="Biotron", reparto="Radiologia", room="Sala TC")

    dplan = MaintenancePlan.objects.create(
        title="Preventiva TC", customer=cust, target="device", schedule_type=ScheduleType.INTERVAL,
        interval_unit=IntervalUnit.MONTHS, interval_value=6, next_due_date=today - timedelta(days=3),
    )
    a, b = dev(f"SN-A-{_uid()}"), dev(f"SN-B-{_uid()}")
    ma = MaintenancePlanDevice.objects.create(plan=dplan, device=a)
    MaintenancePlanDevice.objects.create(plan=dplan, device=b)
    itype = InventoryType.objects.get_or_create(key=f"td_srv_{_uid()}", defaults={"label": "Server"})[0]
    ist = InventoryStatus.objects.get_or_create(key="in_use", defaults={"label": "In use"})[0]
    iplan = MaintenancePlan.objects.create(
        title="PM Server", customer=cust, schedule_type=ScheduleType.INTERVAL,
        interval_unit=IntervalUnit.YEARS, interval_value=1, next_due_date=today + timedelta(days=10),
    )
    iplan.inventory_types.set([itype])
    inv = Inventory.objects.create(customer=cust, site=site, name="SRV-1", status=ist, type=itype)
    return {"cust": cust, "today": today, "dplan": dplan, "iplan": iplan, "a": a, "b": b, "ma": ma, "inv": inv}


def _rows(client, **params):
    return client.get(TODO, params).data["results"]


def test_device_rows_only_with_target(client, w):
    assert {r["target"] for r in _rows(client)} == {"inventory"}
    rows = _rows(client, target="device")
    assert {r["device_id"] for r in rows} == {w["a"].id, w["b"].id}
    r = next(r for r in rows if r["device_id"] == w["a"].id)
    assert r["target"] == "device" and r["serial_number"] == w["a"].serial_number
    assert r["reparto"] == "Radiologia" and r["room"] == "Sala TC" and "Aquilion" in r["device_label"]
    assert r["plan_device_id"] == w["ma"].id and "inventory_id" not in r
    assert {r["target"] for r in _rows(client, target="all")} == {"inventory", "device"}


def test_device_override_and_done_cycle(client, w):
    new = w["today"] + timedelta(days=40)
    w["ma"].due_date_override = new
    w["ma"].save()
    MaintenanceEvent.objects.create(plan=w["dplan"], device=w["b"], performed_at=w["today"] - timedelta(days=10), result="ok")
    rows = _rows(client, target="device")
    assert [r["device_id"] for r in rows] == [w["a"].id]
    assert rows[0]["next_due_date"] == str(new) and rows[0]["due_date_override"] == str(new)
    MaintenanceEvent.objects.filter(device=w["b"]).update(result="partial")
    rows = {r["device_id"]: r for r in _rows(client, target="device")}
    assert rows[w["b"].id]["last_result"] == "partial"


def test_unfollowed_device_disappears(client, w):
    Device.objects.filter(pk=w["a"].pk).update(vendor="")
    assert {r["device_id"] for r in _rows(client, target="device")} == {w["b"].id}
    assert client.get(STATS, {"target": "device"}).data["total"] == 1
    plan = next(p for p in client.get("/api/maintenance-plans/", {"target": "device"}).data["results"] if p["id"] == w["dplan"].id)
    assert plan["covered_count"] == 1
    Device.objects.filter(pk=w["a"].pk).update(vendor="Biotron")
    assert len(_rows(client, target="device")) == 2


def test_other_overdue(client, w):
    s = client.get(STATS, {"target": "inventory"}).data
    assert s["total"] == 1 and s["other_overdue"] == 2
    s = client.get(STATS, {"target": "device"}).data
    assert s["overdue"] == 2 and s["other_overdue"] == 0
    s = client.get(STATS, {"target": "all"}).data
    assert s["total"] == 3 and s["other_overdue"] == 0


def test_jobs_see_both_targets(w):
    assert {r["target"] for r in todo_rows_for_jobs()} == {"inventory", "device"}


def test_plans_list_filter_target(client, w):
    ids = {p["id"] for p in client.get("/api/maintenance-plans/", {"target": "device"}).data["results"]}
    assert ids == {w["dplan"].id}
    plan = next(p for p in client.get("/api/maintenance-plans/").data["results"] if p["id"] == w["dplan"].id)
    assert plan["todo_count"] == 2 and plan["overdue_count"] == 2


def test_plan_stats_target(client, w):
    s = client.get("/api/maintenance-plans/plan-stats/", {"target": "device"}).data
    assert s["active"] == 1 and s["covered"] == 2 and s["with_overdue"] == 1


def test_search_by_serial(client, w):
    rows = _rows(client, target="device", search=w["b"].serial_number.lower())
    assert [r["device_id"] for r in rows] == [w["b"].id]


def test_todo_filter_device(client, w):
    rows = _rows(client, target="device", device=w["a"].id)
    assert [r["device_id"] for r in rows] == [w["a"].id]
