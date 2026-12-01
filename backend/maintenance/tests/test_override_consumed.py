"""Una scadenza spostata (override) vale per una sola esecuzione: il rapportino fatto la consuma.

Prima l'override restava per sempre e, se il piano era già avanzato al ciclo successivo,
l'asset restava tra le scadute anche dopo il rapportino.
"""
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
import importlib

from django.apps import apps as django_apps

from maintenance.api.helpers import consume_override
from maintenance.models import (
    IntervalUnit, MaintenanceEvent, MaintenancePlan, MaintenancePlanDevice, MaintenancePlanInventory,
    ScheduleType, Tech,
)

pytestmark = pytest.mark.django_db
TODO = "/api/maintenance-plans/todo/"
EVENTS = "/api/maintenance-events/"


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
    """Piano semestrale già avanzato (scade fra 7 mesi); un asset ha la scadenza spostata a 25 giorni fa."""
    today = timezone.localdate()
    ss = SiteStatus.objects.get_or_create(key=f"oc_ss_{_uid()}", defaults={"label": "Active"})[0]
    ist = InventoryStatus.objects.get_or_create(key="in_use", defaults={"label": "In use"})[0]
    srv = InventoryType.objects.get_or_create(key=f"oc_srv_{_uid()}", defaults={"label": "Server"})[0]
    cust = Customer.objects.create(name=f"OC_{_uid()}")
    site = Site.objects.create(customer=cust, name="HQ", status=ss)
    plan = MaintenancePlan.objects.create(
        title="Storage", customer=cust, schedule_type=ScheduleType.INTERVAL,
        interval_unit=IntervalUnit.MONTHS, interval_value=6, next_due_date=today + timedelta(days=210),
    )
    plan.inventory_types.set([srv])
    inv = Inventory.objects.create(customer=cust, site=site, name="STOR-1", status=ist, type=srv)
    piv = MaintenancePlanInventory.objects.create(plan=plan, inventory=inv, due_date_override=today - timedelta(days=25))
    tech = Tech.objects.create(first_name="Mario", last_name="Rossi", email="m@example.com")
    return {"today": today, "plan": plan, "inv": inv, "piv": piv, "tech": tech, "cust": cust, "site": site}


def _row(client, w):
    rows = client.get(TODO, {"customer": w["cust"].id}).data["results"]
    return next((r for r in rows if r["inventory_id"] == w["inv"].id), None)


def _post(client, w, result, **extra):
    body = {"plan": w["plan"].id, "inventory": w["inv"].id, "performed_at": str(w["today"]), "result": result,
            "notes": "fatto", **extra}
    if result != "not_planned":
        body["tech"] = w["tech"].id
    return client.post(EVENTS, body, format="json")


def test_before_report_the_moved_due_is_overdue(client, w):
    row = _row(client, w)
    assert row["due_date_override"] == str(w["today"] - timedelta(days=25))


@pytest.mark.parametrize("result", ["ok", "ko", "not_planned"])
def test_done_report_consumes_override(client, w, result):
    assert _post(client, w, result).status_code == 201
    w["piv"].refresh_from_db()
    assert w["piv"].due_date_override is None
    w["plan"].refresh_from_db()
    row = _row(client, w)
    # Torna a seguire il piano: o è già fatta per il ciclo o scade con il piano, non è più scaduta.
    assert row is None or row["next_due_date"] == str(w["plan"].next_due_date)


def test_partial_keeps_override(client, w):
    assert _post(client, w, "partial").status_code == 201
    w["piv"].refresh_from_db()
    assert w["piv"].due_date_override == w["today"] - timedelta(days=25)


def test_set_not_planned_consumes_override(client, w):
    ev = MaintenanceEvent.objects.create(plan=w["plan"], inventory=w["inv"], performed_at=w["today"], result="partial", tech=w["tech"])
    assert client.patch(f"{EVENTS}{ev.id}/set-not-planned/").status_code == 200
    w["piv"].refresh_from_db()
    assert w["piv"].due_date_override is None


def test_consume_override_for_device_membership(w):
    set_settings({"general.vendors": "Biotron"})
    dplan = MaintenancePlan.objects.create(
        title="TC", customer=w["cust"], target="device", schedule_type=ScheduleType.INTERVAL,
        interval_unit=IntervalUnit.MONTHS, interval_value=6, next_due_date=w["today"] + timedelta(days=210),
    )
    dev = Device.objects.create(customer=w["cust"], site=w["site"], type=DeviceType.objects.create(name=f"T_{_uid()}"),
                                status=DeviceStatus.objects.create(name=f"S_{_uid()}"), serial_number=f"SN{_uid()}",
                                vendor="Biotron")
    m = MaintenancePlanDevice.objects.create(plan=dplan, device=dev, due_date_override=w["today"] - timedelta(days=25))
    ev = MaintenanceEvent.objects.create(plan=dplan, device=dev, performed_at=w["today"], result="ok", tech=w["tech"])
    consume_override(ev)
    m.refresh_from_db()
    assert m.due_date_override is None


def test_clear_consumed_overrides_fixes_existing_data(w):
    # Dato già rotto: rapportino fatto dopo lo spostamento, override rimasto.
    MaintenanceEvent.objects.create(plan=w["plan"], inventory=w["inv"], performed_at=w["today"], result="ok", tech=w["tech"])
    # Un altro asset con override ma nessun rapportino dopo: resta.
    other = Inventory.objects.create(customer=w["cust"], site=w["site"], name="STOR-2", status=w["inv"].status, type=w["inv"].type)
    keep = MaintenancePlanInventory.objects.create(plan=w["plan"], inventory=other, due_date_override=w["today"] - timedelta(days=25))
    # Un rapportino molto vecchio (prima del ciclo dello spostamento) non consuma.
    MaintenanceEvent.objects.create(plan=w["plan"], inventory=other, performed_at=w["today"] - timedelta(days=400), result="ok", tech=w["tech"])
    importlib.import_module("maintenance.migrations.0014_clear_consumed_overrides")._clear(django_apps, None)
    w["piv"].refresh_from_db()
    keep.refresh_from_db()
    assert w["piv"].due_date_override is None
    assert keep.due_date_override is not None
