"""Viste della pagina MI di Archie: non operativi, senza contratto attivo, senza piano attivo."""
from __future__ import annotations

import datetime

import pytest

from contracts.models import Contract, ContractDevice
from device.models import DeviceStatus
from maintenance.models import MaintenancePlan, MaintenancePlanDevice

from .test_device_vendor import _client, _ids, _internal_user, world  # noqa: F401

pytestmark = pytest.mark.django_db


def _contract(customer, **kw):
    return Contract.objects.create(customer=customer, title="Assistenza", company="Biotron", status=kw.pop("status", "attivo"),
                                   start_date=datetime.date(2026, 1, 1), end_date=datetime.date(2027, 1, 1), **kw)


def test_device_views_and_summary(world):
    from device.models import Device
    in_uso = DeviceStatus.objects.get_or_create(name="In uso")[0]
    guasto = DeviceStatus.objects.get_or_create(name="Guasto")[0]
    a = world["a"]
    Device.objects.filter(pk=a.pk).update(status=guasto)
    ok = Device.objects.create(customer=world["customer"], site=world["site"], type=world["type"], status=in_uso,
                               serial_number="SN-OK-1", vendor="Biotron")
    ContractDevice.objects.create(contract=_contract(world["customer"]), device=ok)
    plan = MaintenancePlan.objects.create(customer=world["customer"], target="device", title="Piano", schedule_type="interval",
                                          interval_unit="months", interval_value=12, next_due_date=datetime.date(2027, 1, 1))
    MaintenancePlanDevice.objects.create(plan=plan, device=ok)

    client = _client(_internal_user())
    assert _ids(client.get("/api/devices/")) == {a.id, ok.id}
    assert _ids(client.get("/api/devices/", {"not_operational": "true"})) == {a.id}
    assert _ids(client.get("/api/devices/", {"no_contract": "true"})) == {a.id}
    assert _ids(client.get("/api/devices/", {"no_plan": "true"})) == {a.id}

    s = client.get("/api/devices/summary/").json()
    assert (s["total"], s["not_operational"], s["no_contract"], s["no_plan"]) == (2, 1, 1, 1)
    assert {v["vendor"]: v["count"] for v in s["by_vendor"]} == {"Philips": 1, "Biotron": 1}


def test_closed_contract_does_not_count(world):
    client = _client(_internal_user())
    ContractDevice.objects.create(contract=_contract(world["customer"], status="chiuso"), device=world["a"])
    assert _ids(client.get("/api/devices/", {"no_contract": "true"})) == {world["a"].id}
