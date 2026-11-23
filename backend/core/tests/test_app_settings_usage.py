"""Le Impostazioni di Archie sostituiscono i valori fissi (spec 2026-11-23)."""
from __future__ import annotations

import datetime
import uuid
from datetime import timedelta
from unittest import mock

import pytest
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from attendance.models import LeaveArea
from core.app_settings import set_settings
from core.models import AreaTask
from crm.models import Customer
from issues.models import Issue
from maintenance.tests.test_todo import setup  # noqa: F401  (fixture)
from notifications.models import Notification

pytestmark = pytest.mark.django_db
User = get_user_model()


def _uid():
    return uuid.uuid4().hex[:6]


def _admin():
    c = APIClient()
    c.force_authenticate(User.objects.create_superuser(username=f"adm_{_uid()}", email="a@example.com", password="pw"))
    return c


def test_office_digest_uses_window(monkeypatch):
    from notifications import maintenance_office as mo

    seen = {}
    monkeypatch.setattr(mo, "_todo_rows", lambda today, until: seen.setdefault("until", until) and [])
    set_settings({"maintenance.office_emails": "m@biotron.it", "maintenance.office_window_days": 10})
    today = datetime.date(2026, 11, 23)
    mo.send_maintenance_office_digest(today)
    assert seen["until"] == today + timedelta(days=10)


def test_in_app_notifications_use_window(setup):  # noqa: F811
    User.objects.create_user(username=f"t_{_uid()}", password="pw", email="t@example.com")

    def titles():
        return set(Notification.objects.filter(notification_type="maintenance_due").values_list("title", flat=True))

    # WS-1 ha la scadenza spostata a +90 giorni: fuori dai 30 di oggi, dentro una finestra di 100.
    call_command("refresh_notifications")
    assert "WS-1" not in titles()
    set_settings({"maintenance.notify_window_days": 100})
    call_command("refresh_notifications")
    assert "WS-1" in titles()


def test_deadline_digest_uses_hour(capsys):
    set_settings({"notifications.digest_hour": 9})
    eight = timezone.make_aware(datetime.datetime(2026, 11, 23, 8, 5))
    with mock.patch("django.utils.timezone.localtime", return_value=eight):
        call_command("send_deadline_digest")
    assert "Fuori orario" in capsys.readouterr().out


def test_contract_reminders_use_hour(capsys):
    set_settings({"notifications.digest_hour": 9})
    eight = timezone.make_aware(datetime.datetime(2026, 11, 23, 8, 5))
    with mock.patch("django.utils.timezone.localtime", return_value=eight):
        call_command("send_contract_reminders")
    assert "Fuori orario" in capsys.readouterr().out


def test_autoclose_uses_days():
    author = User.objects.create_superuser(username=f"su_{_uid()}", password="pw", email="s@x.it")
    issue = Issue.objects.create(title="X", customer=Customer.objects.create(name=f"C_{_uid()}"), created_by=author,
                                 status="resolved", closed_at=timezone.localdate() - timedelta(days=3))
    set_settings({"issues.autoclose_days": 5})
    call_command("close_resolved_issues")
    issue.refresh_from_db()
    assert issue.status == "resolved"
    set_settings({"issues.autoclose_days": 2})
    call_command("close_resolved_issues")
    issue.refresh_from_db()
    assert issue.status == "closed"


def test_customers_summary_expiring_days():
    set_settings({"contracts.expiring_days": 30})
    assert _admin().get("/api/customers/summary/").data["expiring_days"] == 30


def test_area_tasks_hide_completed_days():
    area = LeaveArea.objects.create(key=f"a_{_uid()}", label="Area")
    t = AreaTask.objects.create(area=area, title="Fatto", status=AreaTask.STATUS_COMPLETATO, completed_at=timezone.now() - timedelta(days=5))
    c = _admin()

    def ids():
        d = c.get("/api/area-tasks/").data
        return {x["id"] for x in (d["results"] if isinstance(d, dict) else d)}

    assert t.id not in ids()
    set_settings({"area_tasks.hide_completed_days": 10})
    assert t.id in ids()


def test_plan_default_alert_days():
    set_settings({"maintenance.default_alert_days": 21})
    from core.models import InventoryType

    itype = InventoryType.objects.get_or_create(key=f"t_{_uid()}", defaults={"label": "Server"})[0]
    r = _admin().post("/api/maintenance-plans/", {
        "customer": Customer.objects.create(name=f"C_{_uid()}").id, "title": "P", "schedule_type": "interval",
        "interval_unit": "years", "interval_value": 1, "next_due_date": "2027-01-01", "inventory_types": [itype.id],
    }, format="json")
    assert r.status_code == 201, r.data
    assert r.data["alert_days_before"] == 21


def test_issue_upload_limit():
    set_settings({"uploads.issue_max_mb": 1})
    author = User.objects.create_superuser(username=f"su_{_uid()}", password="pw", email="s@x.it")
    issue = Issue.objects.create(title="X", customer=Customer.objects.create(name=f"C_{_uid()}"), created_by=author)
    big = SimpleUploadedFile("log.txt", b"a" * (2 * 1024 * 1024), content_type="text/plain")
    r = _admin().post(f"/api/issues/{issue.pk}/attachments/", {"file": big}, format="multipart")
    assert r.status_code == 400
    assert "1 MB" in str(r.data) or "1,0 MB" in str(r.data) or "1.0 MB" in str(r.data)
