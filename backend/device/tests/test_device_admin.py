"""Admin Django dei Device: vendor da assegnare ai device del Portal, con filtri,
azioni multiple e Audit di Archie (spec Device in Archie, 2026-11-21)."""
from __future__ import annotations

import uuid

import pytest
from django.contrib.auth import get_user_model
from django.test import Client

from audit.models import AuditEvent
from core.models import SiteStatus
from crm.models import Customer, Site
from device.models import Device, DeviceStatus, DeviceType

pytestmark = pytest.mark.django_db

User = get_user_model()
URL = "/admin/device/device/"


@pytest.fixture
def admin_client():
    su = User.objects.create_superuser(username=f"adm_{uuid.uuid4().hex[:6]}", password="pw", email="a@example.com")
    c = Client()
    c.force_login(su)
    return c


@pytest.fixture
def devices():
    ss = SiteStatus.objects.get_or_create(key="adm_ss", defaults={"label": "Active"})[0]
    st = DeviceStatus.objects.get_or_create(name="Attivo_adm")[0]
    tp = DeviceType.objects.get_or_create(name="Tipo_adm")[0]
    cust = Customer.objects.create(name="Cliente admin")
    site = Site.objects.create(customer=cust, name="HQ", status=ss)
    mk = lambda v: Device.objects.create(customer=cust, site=site, type=tp, status=st, vendor=v, serial_number=f"S-{uuid.uuid4().hex[:6]}")  # noqa: E731
    return {"none": mk(""), "out": mk("Acme"), "philips": mk("Philips"), "none2": mk("")}


def _listed(resp, devs):
    html = resp.content.decode()
    return {k for k, d in devs.items() if f'/admin/device/device/{d.pk}/change/' in html}


def test_admin_changelist_filters(admin_client, devices):
    assert _listed(admin_client.get(URL, {"vendor": "__none__"}), devices) == {"none", "none2"}
    assert _listed(admin_client.get(URL, {"vendor": "__out__"}), devices) == {"out"}
    assert _listed(admin_client.get(URL, {"vendor": "Philips"}), devices) == {"philips"}


def test_admin_set_vendor_action_and_audit(admin_client, devices):
    ids = [devices["none"].pk, devices["none2"].pk]
    resp = admin_client.post(URL, {"action": "set_vendor", "_selected_action": ids, "vendor": "Philips", "apply": "1"})
    assert resp.status_code in (200, 302)
    assert set(Device.objects.filter(pk__in=ids).values_list("vendor", flat=True)) == {"Philips"}
    events = AuditEvent.objects.filter(object_id__in=[str(i) for i in ids])
    assert events.count() == 2
    assert all(e.changes["vendor"] == {"from": "", "to": "Philips"} for e in events)


def test_admin_clear_vendor_action_and_audit(admin_client, devices):
    d = devices["philips"]
    admin_client.post(URL, {"action": "clear_vendor", "_selected_action": [d.pk]})
    d.refresh_from_db()
    assert d.vendor == ""
    ev = AuditEvent.objects.get(object_id=str(d.pk))
    assert ev.changes["vendor"] == {"from": "Philips", "to": ""}


def test_admin_change_form_rejects_unknown_vendor(admin_client, devices):
    d = devices["none"]
    resp = admin_client.get(f"{URL}{d.pk}/change/")
    assert resp.status_code == 200
    form = resp.context["adminform"].form
    choices = [c[0] for c in form.fields["vendor"].choices]
    assert "" in choices and "Philips" in choices and "Acme" not in choices
