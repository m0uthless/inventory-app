"""Correzioni minori del lato predefinito (revisione del 23/11)."""
from __future__ import annotations

import uuid

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from audit.models import AuditEvent

pytestmark = pytest.mark.django_db


def test_group_create_audits_side():
    c = APIClient()
    c.force_authenticate(get_user_model().objects.create_superuser(username=f"adm_{uuid.uuid4().hex[:6]}", email="a@example.com", password="pw"))
    r = c.post("/api/admin-groups/", {"name": f"Device_{uuid.uuid4().hex[:6]}", "default_asset_side": "device"}, format="json")
    assert r.status_code == 201, r.data
    ev = AuditEvent.objects.filter(action="create").order_by("-id").first()
    assert "default_asset_side" in (ev.changes or {}).get("fields", [])
