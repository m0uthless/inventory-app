"""Nuove voci delle Impostazioni di Archie (spec 2026-11-23)."""
from __future__ import annotations

import uuid

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from core.app_settings import (
    SETTINGS, SettingError, int_setting, set_settings, upload_max_bytes, waiting_reason_label, waiting_reasons,
)
from core.models import AppSetting
from core.testing import make_archie_user

pytestmark = pytest.mark.django_db

EXPECTED = {
    "maintenance.office_window_days": 30, "maintenance.notify_window_days": 30, "maintenance.default_alert_days": 14,
    "issues.autoclose_days": 2, "contracts.expiring_days": 60, "notifications.digest_hour": 8,
    "notifications.deadline_days": 3, "area_tasks.hide_completed_days": 3,
    "uploads.issue_max_mb": 25, "uploads.contract_max_mb": 15, "uploads.po_max_mb": 15,
    "uploads.expense_max_mb": 15, "uploads.feedback_max_mb": 10,
}


def _uid():
    return uuid.uuid4().hex[:6]


def test_new_keys_and_defaults():
    for key, default in EXPECTED.items():
        assert key in SETTINGS and int_setting(key) == default, key
    assert "issues.waiting_reasons" in SETTINGS
    assert SETTINGS["uploads.issue_max_mb"].unit == "MB"


def test_waiting_reasons_default_and_label():
    assert waiting_reasons() == [("philips", "Philips"), ("elco", "Elco"), ("cliente", "Cliente"), ("exprivia", "Exprivia"), ("altro", "Altro")]
    set_settings({"issues.waiting_reasons": "Philips\nSiemens Healthineers"})
    assert waiting_reasons() == [("philips", "Philips"), ("siemens healthineers", "Siemens Healthineers")]
    assert waiting_reason_label("siemens healthineers") == "Siemens Healthineers"
    assert waiting_reason_label("elco") == "Elco"  # tolto dall'elenco: nome dalla chiave
    assert waiting_reason_label("") == ""


def test_upload_limits_and_cap():
    assert upload_max_bytes("issue") == 25 * 1024 * 1024
    assert upload_max_bytes("feedback") == 10 * 1024 * 1024
    with pytest.raises(SettingError):
        set_settings({"uploads.issue_max_mb": 26})


def test_out_of_range_row_falls_back_to_default():
    AppSetting.objects.create(key="notifications.digest_hour", value="999")
    assert int_setting("notifications.digest_hour") == 8


def test_public_endpoint():
    c = APIClient()
    c.force_authenticate(make_archie_user(username=f"u_{_uid()}", password="pw"))
    r = c.get("/api/app-settings/public/")
    assert r.status_code == 200
    assert r.data["waiting_reasons"][0] == {"key": "philips", "label": "Philips"}
    assert r.data["maintenance_default_alert_days"] == 14
    assert r.data["upload_max_mb"]["issue"] == 25
    assert r.data["issues_autoclose_days"] == 2
    assert r.data["area_tasks_hide_completed_days"] == 3
    assert r.data["maintenance_notify_window_days"] == 30
    assert r.data["notifications_digest_hour"] == 8


def test_public_endpoint_refuses_portal_users():
    from crm.models import Customer
    from portal.models import PortalUserProfile

    cust = Customer.objects.create(name=f"P_{_uid()}")
    u = get_user_model().objects.create_user(username=f"p_{_uid()}", password="pw")
    prof = PortalUserProfile.objects.create(user=u, customer=cust)
    prof.customers.add(cust)
    c = APIClient()
    c.force_authenticate(u)
    assert c.get("/api/app-settings/public/").status_code == 403
