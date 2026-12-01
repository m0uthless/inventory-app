"""Motivi dell'attesa dalle Impostazioni di Archie (spec 2026-11-23)."""
from __future__ import annotations

import uuid

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from attendance.models import LeaveArea
from core.app_settings import set_settings
from core.models import AreaTask
from crm.models import Customer
from issues.models import Issue

pytestmark = pytest.mark.django_db
User = get_user_model()


def _uid():
    return uuid.uuid4().hex[:6]


@pytest.fixture
def c():
    cl = APIClient()
    cl.force_authenticate(User.objects.create_superuser(username=f"adm_{_uid()}", email="a@example.com", password="pw"))
    set_settings({"issues.waiting_reasons": "Philips\nSiemens Healthineers"})
    return cl


def _issue(**kw):
    author = User.objects.create_superuser(username=f"su_{_uid()}", password="pw", email="s@x.it")
    return Issue.objects.create(title="X", customer=Customer.objects.create(name=f"C_{_uid()}"), created_by=author, **kw)


def test_issue_new_reason_from_list(c):
    i = _issue()
    r = c.patch(f"/api/issues/{i.pk}/", {"status": "waiting", "waiting_reason": "siemens healthineers"}, format="json")
    assert r.status_code == 200, r.data
    assert r.data["waiting_reason_label"] == "Siemens Healthineers"


def test_issue_removed_reason_refused(c):
    r = c.patch(f"/api/issues/{_issue().pk}/", {"status": "waiting", "waiting_reason": "elco"}, format="json")
    assert r.status_code == 400 and "waiting_reason" in r.data


def test_issue_keeps_old_reason_on_other_edits(c):
    i = _issue(status="waiting", waiting_reason="elco")
    r = c.patch(f"/api/issues/{i.pk}/", {"title": "Nuovo titolo"}, format="json")
    assert r.status_code == 200, r.data
    assert r.data["waiting_reason_label"] == "Elco"


def test_area_task_reasons(c):
    area = LeaveArea.objects.create(key=f"a_{_uid()}", label="A")
    t = AreaTask.objects.create(area=area, title="T")
    r = c.patch(f"/api/area-tasks/{t.pk}/", {"status": AreaTask.STATUS_IN_ATTESA, "waiting_reason": "siemens healthineers"}, format="json")
    assert r.status_code == 200, r.data
    assert r.data["waiting_reason_label"] == "Siemens Healthineers"
    t2 = AreaTask.objects.create(area=area, title="T2")
    r = c.patch(f"/api/area-tasks/{t2.pk}/", {"status": AreaTask.STATUS_IN_ATTESA, "waiting_reason": "elco"}, format="json")
    assert r.status_code == 400
    t3 = AreaTask.objects.create(area=area, title="T3", status=AreaTask.STATUS_IN_ATTESA, waiting_reason="elco")
    r = c.patch(f"/api/area-tasks/{t3.pk}/", {"title": "Altro titolo"}, format="json")
    assert r.status_code == 200 and r.data["waiting_reason_label"] == "Elco"
