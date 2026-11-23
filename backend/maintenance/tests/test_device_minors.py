"""Correzioni minori della manutenzione dei device (revisione del 23/11)."""
from __future__ import annotations

import uuid
from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from core.app_settings import set_settings
from core.models import SiteStatus
from crm.models import Customer, Site
from device.models import Device, DeviceStatus, DeviceType
from maintenance.models import IntervalUnit, MaintenanceEvent, MaintenancePlan, MaintenancePlanDevice, ScheduleType, Tech

pytestmark = pytest.mark.django_db
User = get_user_model()


def _uid():
    return uuid.uuid4().hex[:6]


@pytest.fixture
def w():
    set_settings({"general.vendors": "Biotron"})
    ss = SiteStatus.objects.get_or_create(key=f"dmi_{_uid()}", defaults={"label": "Active"})[0]
    cust = Customer.objects.create(name=f"DMI_{_uid()}")
    site = Site.objects.create(customer=cust, name="HQ", status=ss)
    dev = Device.objects.create(customer=cust, site=site, type=DeviceType.objects.create(name=f"T_{_uid()}"),
                                status=DeviceStatus.objects.create(name=f"S_{_uid()}"), serial_number=f"SN-{_uid()}", vendor="Biotron")
    today = timezone.localdate()
    plan = MaintenancePlan.objects.create(title="P", customer=cust, target="device", schedule_type=ScheduleType.INTERVAL,
                                          interval_unit=IntervalUnit.YEARS, interval_value=1, next_due_date=today + timedelta(days=30))
    member = MaintenancePlanDevice.objects.create(plan=plan, device=dev)
    tech = Tech.objects.create(first_name="T", last_name="E", email="t@example.com")
    c = APIClient()
    c.force_authenticate(User.objects.create_superuser(username=f"adm_{_uid()}", email="a@example.com", password="pw"))
    return {"dev": dev, "plan": plan, "member": member, "tech": tech, "c": c, "today": today}


def test_old_event_editable_after_device_left_plan(w):
    ev = MaintenanceEvent.objects.create(plan=w["plan"], device=w["dev"], performed_at=w["today"], result="ok", tech=w["tech"])
    w["member"].deleted_at = timezone.now()
    w["member"].save()
    r = w["c"].patch(f"/api/maintenance-events/{ev.id}/", {"notes": "Aggiunta nota"}, format="json")
    assert r.status_code == 200, r.data


def test_plan_list_ignores_events_of_unfollowed_devices(w):
    MaintenanceEvent.objects.create(plan=w["plan"], device=w["dev"], performed_at=w["today"] - timedelta(days=2), result="ok", tech=w["tech"])
    Device.objects.filter(pk=w["dev"].pk).update(vendor="")
    row = next(p for p in w["c"].get("/api/maintenance-plans/", {"target": "device"}).data["results"] if p["id"] == w["plan"].id)
    assert row["last_done_date"] is None
    assert not row["completed_count"]


def test_plan_devices_refuse_portal_users(w):
    from portal.models import PortalUserProfile

    u = User.objects.create_user(username=f"p_{_uid()}", password="pw")
    prof = PortalUserProfile.objects.create(user=u, customer=w["plan"].customer)
    prof.customers.add(w["plan"].customer)
    from django.contrib.auth.models import Permission
    u.user_permissions.add(*Permission.objects.filter(codename__in=["view_maintenanceplan", "change_maintenanceplan"]))
    c = APIClient()
    c.force_authenticate(u)
    assert c.get("/api/maintenance-plan-devices/").status_code == 403


def test_todo_stats_only_other_overdue(w):
    r = w["c"].get("/api/maintenance-plans/todo-stats/", {"target": "inventory", "only": "other_overdue"})
    assert r.status_code == 200
    assert set(r.data) == {"other_overdue"}
