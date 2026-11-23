"""/api/maintenance-plan-devices/ (spec 2026-11-22): i device di un piano Device."""
from __future__ import annotations

import uuid
from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.utils import timezone
from rest_framework.test import APIClient

from attendance.models import LeaveArea
from core.app_settings import set_settings
from core.models import SiteStatus
from core.testing import make_archie_user
from crm.models import Customer, Site
from device.models import Device, DeviceStatus, DeviceType
from maintenance.models import IntervalUnit, MaintenancePlan, MaintenancePlanDevice, ScheduleType

pytestmark = pytest.mark.django_db
URL = "/api/maintenance-plan-devices/"


def _uid():
    return uuid.uuid4().hex[:6]


def _client(user):
    c = APIClient()
    c.force_authenticate(user=user)
    return c


@pytest.fixture
def admin():
    return _client(get_user_model().objects.create_superuser(username=f"adm_{_uid()}", email="a@example.com", password="pw"))


@pytest.fixture
def world():
    set_settings({"general.vendors": "Biotron"})
    ss = SiteStatus.objects.get_or_create(key=f"pd_ss_{_uid()}", defaults={"label": "Active"})[0]
    dstatus = DeviceStatus.objects.create(name=f"Attivo_{_uid()}")
    dtype = DeviceType.objects.create(name=f"RM_{_uid()}")
    cust = Customer.objects.create(name=f"PD_{_uid()}")
    other = Customer.objects.create(name=f"PD2_{_uid()}")
    site = Site.objects.create(customer=cust, name="HQ", status=ss)
    osite = Site.objects.create(customer=other, name="Altro", status=ss)

    def dev(vendor="Biotron", customer=cust, s=site):
        return Device.objects.create(customer=customer, site=s, type=dtype, status=dstatus,
                                     serial_number=f"SN-{_uid()}", vendor=vendor, reparto="Radiologia", room="Sala 1")

    today = timezone.localdate()

    def plan(target="device", area=None):
        return MaintenancePlan.objects.create(
            title=f"P {_uid()}", customer=cust, target=target, area=area, schedule_type=ScheduleType.INTERVAL,
            interval_unit=IntervalUnit.YEARS, interval_value=1, next_due_date=today + timedelta(days=20),
        )

    return {"dev": dev, "plan": plan, "cust": cust, "other": other, "osite": osite, "today": today}


def test_add_followed_device(admin, world):
    p, d = world["plan"](), world["dev"]()
    r = admin.post(URL, {"plan": p.id, "device": d.id}, format="json")
    assert r.status_code == 201, r.data
    assert r.data["device_serial"] == d.serial_number
    assert r.data["reparto"] == "Radiologia" and r.data["room"] == "Sala 1"
    assert r.data["effective_due_date"] == str(p.next_due_date)
    again = admin.post(URL, {"plan": p.id, "device": d.id}, format="json")
    assert again.status_code == 400


def test_reject_unfollowed_or_foreign_device(admin, world):
    p = world["plan"]()
    r = admin.post(URL, {"plan": p.id, "device": world["dev"]("").id}, format="json")
    assert r.status_code == 400 and "device" in r.data
    foreign = world["dev"]("Biotron", world["other"], world["osite"])
    r = admin.post(URL, {"plan": p.id, "device": foreign.id}, format="json")
    assert r.status_code == 400 and "device" in r.data


def test_reject_on_inventory_plan(admin, world):
    p = world["plan"]("inventory")
    r = admin.post(URL, {"plan": p.id, "device": world["dev"]().id}, format="json")
    assert r.status_code == 400 and "plan" in r.data


def test_area_rules(world):
    from core.models import UserProfile

    mine = LeaveArea.objects.create(key=f"a_{_uid()}", label="Mia")
    theirs = LeaveArea.objects.create(key=f"b_{_uid()}", label="Altra")
    user = make_archie_user(username=f"u_{_uid()}", password="pw")
    user.user_permissions.add(*Permission.objects.filter(
        content_type__app_label="maintenance", codename__in=["view_maintenanceplan", "change_maintenanceplan"]))
    prof, _ = UserProfile.objects.get_or_create(user=user)
    prof.leave_area = mine
    prof.save(update_fields=["leave_area"])
    user = get_user_model().objects.get(pk=user.pk)
    p = world["plan"](area=theirs)
    r = _client(user).post(URL, {"plan": p.id, "device": world["dev"]().id}, format="json")
    assert r.status_code == 403


def test_permission_follows_plan_perms(world):
    user = make_archie_user(username=f"u_{_uid()}", password="pw")
    user.user_permissions.add(Permission.objects.get(content_type__app_label="maintenance", codename="view_maintenanceplan"))
    p = world["plan"]()
    c = _client(user)
    assert c.get(URL, {"plan": p.id}).status_code == 200
    assert c.post(URL, {"plan": p.id, "device": world["dev"]().id}, format="json").status_code == 403
    user.user_permissions.add(Permission.objects.get(content_type__app_label="maintenance", codename="change_maintenanceplan"))
    user = get_user_model().objects.get(pk=user.pk)
    assert _client(user).post(URL, {"plan": p.id, "device": world["dev"]().id}, format="json").status_code == 201


def test_list_hides_unfollowed(admin, world):
    p, d = world["plan"](), world["dev"]()
    MaintenancePlanDevice.objects.create(plan=p, device=d)
    assert len(admin.get(URL, {"plan": p.id}).data["results"]) == 1
    Device.objects.filter(pk=d.pk).update(vendor="")
    assert admin.get(URL, {"plan": p.id}).data["results"] == []


def test_override_and_reset(admin, world):
    p, d = world["plan"](), world["dev"]()
    m = MaintenancePlanDevice.objects.create(plan=p, device=d)
    new = world["today"] + timedelta(days=60)
    r = admin.patch(f"{URL}{m.id}/", {"due_date_override": str(new)}, format="json")
    assert r.status_code == 200 and r.data["effective_due_date"] == str(new)
    r = admin.post(f"{URL}{m.id}/reset-override/")
    assert r.status_code == 200 and r.data["effective_due_date"] == str(p.next_due_date)


def test_remove_member(admin, world):
    p, d = world["plan"](), world["dev"]()
    m = MaintenancePlanDevice.objects.create(plan=p, device=d)
    assert admin.delete(f"{URL}{m.id}/").status_code == 204
    m.refresh_from_db()
    assert m.deleted_at is not None


def test_member_has_plan_info_and_device_filter(admin, world):
    p, d, other = world["plan"](), world["dev"](), world["dev"]()
    MaintenancePlanDevice.objects.create(plan=p, device=d)
    MaintenancePlanDevice.objects.create(plan=p, device=other)
    rows = admin.get(URL, {"device": d.id}).data["results"]
    assert len(rows) == 1
    assert rows[0]["plan_title"] == p.title
    assert rows[0]["schedule_type"] == "interval" and rows[0]["interval_unit"] == "years" and rows[0]["interval_value"] == 1


def test_trashed_plan_members_hidden_and_rejected(admin, world):
    from django.utils import timezone as tz

    p, d = world["plan"](), world["dev"]()
    MaintenancePlanDevice.objects.create(plan=p, device=d)
    MaintenancePlan.objects.filter(pk=p.pk).update(deleted_at=tz.now())
    assert admin.get(URL, {"device": d.id}).data["results"] == []
    r = admin.post(URL, {"plan": p.id, "device": world["dev"]().id}, format="json")
    assert r.status_code == 400 and "plan" in r.data


def test_member_reports_plan_active(admin, world):
    p, d = world["plan"](), world["dev"]()
    MaintenancePlanDevice.objects.create(plan=p, device=d)
    MaintenancePlan.objects.filter(pk=p.pk).update(is_active=False)
    rows = admin.get(URL, {"device": d.id}).data["results"]
    assert rows[0]["plan_is_active"] is False
