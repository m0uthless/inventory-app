"""Tariffa €/km nella finestra Utente (spec 2026-11-23)."""
from __future__ import annotations

import uuid
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from core.testing import make_archie_user
from expenses.models import TechnicianKmRate

pytestmark = pytest.mark.django_db


@pytest.fixture
def c():
    cl = APIClient()
    cl.force_authenticate(get_user_model().objects.create_superuser(username=f"adm_{uuid.uuid4().hex[:6]}", email="a@example.com", password="pw"))
    return cl


def test_km_rate_read_write(c):
    u = make_archie_user(username=f"u_{uuid.uuid4().hex[:6]}", password="pw")
    assert c.get(f"/api/admin-users/{u.id}/").data["km_rate"] is None
    r = c.patch(f"/api/admin-users/{u.id}/", {"km_rate": "0.35"}, format="json")
    assert r.status_code == 200, r.data
    assert TechnicianKmRate.objects.get(user=u).rate_per_km == Decimal("0.350")
    assert r.data["km_rate"] == "0.350"
    r = c.patch(f"/api/admin-users/{u.id}/", {"km_rate": "0.4"}, format="json")
    assert TechnicianKmRate.objects.filter(user=u).count() == 1 and r.data["km_rate"] == "0.400"


def test_km_rate_invalid(c):
    u = make_archie_user(username=f"u_{uuid.uuid4().hex[:6]}", password="pw")
    assert c.patch(f"/api/admin-users/{u.id}/", {"km_rate": "-1"}, format="json").status_code == 400
    assert c.patch(f"/api/admin-users/{u.id}/", {"km_rate": "0.3555"}, format="json").status_code == 400
    assert not TechnicianKmRate.objects.filter(user=u).exists()
