"""Il vendor non è più un dato del cliente (spec 2026-11-21): niente `status`
nel modello, nell'API, nel riepilogo; via `/api/customer-statuses/`."""
from __future__ import annotations

import uuid

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from crm.models import Customer

pytestmark = pytest.mark.django_db

User = get_user_model()
VENDOR_KEYS = {"status", "status_key", "status_label"}


@pytest.fixture
def client():
    user = User.objects.create_superuser(username=f"su_{uuid.uuid4().hex[:6]}", email="s@e.com", password="pw")
    c = APIClient()
    c.force_authenticate(user=user)
    return c


def test_customer_payload_has_no_vendor(client):
    customer = Customer.objects.create(name=f"Cliente {uuid.uuid4().hex[:4]}")
    rows = client.get("/api/customers/").json()["results"]
    assert rows and not (VENDOR_KEYS & set(rows[0]))
    detail = client.get(f"/api/customers/{customer.id}/").json()
    assert not (VENDOR_KEYS & set(detail))


def test_create_customer_without_vendor(client):
    resp = client.post("/api/customers/", {"name": "Nuovo cliente senza vendor"}, format="json")
    assert resp.status_code == 201, resp.json()


def test_customer_list_ignores_old_status_param(client):
    a = Customer.objects.create(name="Alfa vendor")
    b = Customer.objects.create(name="Beta vendor")
    resp = client.get("/api/customers/?status=2")
    assert resp.status_code == 200
    assert {a.id, b.id} <= {r["id"] for r in resp.json()["results"]}


def test_summary_has_no_by_vendor(client):
    Customer.objects.create(name="Gamma vendor")
    resp = client.get("/api/customers/summary/")
    assert resp.status_code == 200
    assert "by_vendor" not in resp.json()


def test_customer_statuses_route_gone(client):
    assert client.get("/api/customer-statuses/").status_code == 404
