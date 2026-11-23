"""Correzioni minori delle Impostazioni di Archie (revisione del 23/11)."""
from __future__ import annotations

import uuid
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework import serializers
from rest_framework.test import APIClient

from core.app_settings import SettingError, normalize_waiting_reason, set_settings
from crm.models import Customer
from issues.models import Issue

pytestmark = pytest.mark.django_db
User = get_user_model()


def _uid():
    return uuid.uuid4().hex[:6]


def _admin():
    c = APIClient()
    c.force_authenticate(User.objects.create_superuser(username=f"adm_{_uid()}", email="a@example.com", password="pw"))
    return c


# ── 2 · una sola lettura dell'elenco dei motivi per richiesta ──
def test_issue_list_reads_reasons_once():
    author = User.objects.create_superuser(username=f"su_{_uid()}", password="pw", email="s@x.it")
    cust = Customer.objects.create(name=f"C_{_uid()}")
    for i in range(6):
        Issue.objects.create(title=f"I{i}", customer=cust, created_by=author, status="waiting", waiting_reason="philips")
    c = _admin()
    with CaptureQueriesContext(connection) as ctx:
        r = c.get("/api/issues/", {"page_size": 50})
    assert r.status_code == 200
    reads = [q for q in ctx.captured_queries if "core_appsetting" in q["sql"] and "issues.waiting_reasons" in q["sql"]]
    assert len(reads) <= 1


# ── 3 · elenco con voci che danno la stessa chiave o una chiave troppo lunga ──
def test_reasons_with_same_key_refused():
    with pytest.raises(SettingError):
        set_settings({"issues.waiting_reasons": "Cliente finale\nCliente  finale"})


def test_reason_key_too_long_refused():
    with pytest.raises(SettingError):
        set_settings({"issues.waiting_reasons": "ß" * 40})  # «ß» → «ss»: 80 caratteri di chiave


# ── 4 · il nome del motivo vale come la chiave ──
def test_normalize_accepts_label_and_case():
    set_settings({"issues.waiting_reasons": "Philips\nSiemens Healthineers"})
    assert normalize_waiting_reason("Siemens  Healthineers") == "siemens healthineers"
    assert normalize_waiting_reason("PHILIPS") == "philips"
    assert normalize_waiting_reason("elco", current="elco") == "elco"
    with pytest.raises(serializers.ValidationError):
        normalize_waiting_reason("Elco")


def test_issue_patch_with_label():
    set_settings({"issues.waiting_reasons": "Philips\nSiemens Healthineers"})
    author = User.objects.create_superuser(username=f"su_{_uid()}", password="pw", email="s@x.it")
    i = Issue.objects.create(title="X", customer=Customer.objects.create(name=f"C_{_uid()}"), created_by=author)
    r = _admin().patch(f"/api/issues/{i.pk}/", {"status": "waiting", "waiting_reason": "Siemens Healthineers"}, format="json")
    assert r.status_code == 200, r.data
    i.refresh_from_db()
    assert i.waiting_reason == "siemens healthineers"


# ── 6 · tariffa €/km anche alla creazione dell'utente, con chi l'ha impostata ──
def test_km_rate_on_create():
    from expenses.models import TechnicianKmRate

    c = _admin()
    r = c.post("/api/admin-users/", {"username": f"n_{_uid()}", "password": "Pw-123456789!", "km_rate": "0.42"}, format="json")
    assert r.status_code == 201, r.data
    rate = TechnicianKmRate.objects.get(user_id=r.data["id"])
    assert rate.rate_per_km == Decimal("0.420") and rate.created_by is not None


# ── 8 · limiti degli allegati per contratti, PO, scontrini, screenshot ──
@pytest.mark.parametrize("kind,call", [
    ("contract", lambda f: __import__("contracts.api", fromlist=["_validate_document"])._validate_document(f)),
    ("po", lambda f: __import__("purchaseorders.api", fromlist=["_validate_document"])._validate_document(f)),
    ("expense", lambda f: __import__("expenses.api", fromlist=["ExpenseReceiptSerializer"]).ExpenseReceiptSerializer().validate_file(f)),
    ("feedback", lambda f: __import__("feedback.api", fromlist=["ReportRequestSerializer"]).ReportRequestSerializer().validate_screenshot(f)),
])
def test_upload_limits_other_kinds(kind, call):
    set_settings({f"uploads.{kind}_max_mb": 1})
    big = SimpleUploadedFile("doc.pdf", b"%PDF-1.4\n" + b"a" * (2 * 1024 * 1024), content_type="application/pdf")
    with pytest.raises(serializers.ValidationError) as e:
        call(big)
    assert "1" in str(e.value) and "MB" in str(e.value)


# ── 7 · la nota del tetto vale per tutta la sezione Allegati ──
def test_uploads_section_note():
    from core.app_settings import all_settings

    sec = next(s for s in all_settings()["sections"] if s["key"] == "uploads")
    assert "25 MB" in sec["help"]
    assert all("25 MB" not in r["help"] for r in sec["settings"])
