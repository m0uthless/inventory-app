"""Test delle API `/api/contracts/` e `/api/sellers/` (modulo Contratti, fase 1).

Copre permessi (view_contract, view_contract_value, esclusione Portal),
validazioni (date, device di altro cliente, reminder_days), filtro per anno,
documento PDF, soft delete/restore e anagrafica venditori.
"""
from __future__ import annotations

import uuid
from datetime import date, timedelta

import pytest
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from rest_framework.test import APIClient

from contracts.models import Contract, ContractStatus, Seller
from core.models import SiteStatus
from crm.models import Customer, Site
from device.models import Device, DeviceStatus, DeviceType

pytestmark = pytest.mark.django_db

User = get_user_model()

ALL_CONTRACT_PERMS = ["view_contract", "add_contract", "change_contract", "delete_contract"]


# ─── Helper ──────────────────────────────────────────────────────────────────

def _internal_user(perms: list[str] | None = None):
    user = User.objects.create_user(username=f"contracts_int_{uuid.uuid4().hex[:6]}", password="pw")
    user.user_permissions.add(Permission.objects.get(codename="access_archie"))
    if perms:
        user.user_permissions.add(*Permission.objects.filter(codename__in=perms))
    return user


def _portal_user(customer, perms: list[str] | None = None):
    from portal.models import PortalUserProfile

    user = User.objects.create_user(username=f"contracts_portal_{uuid.uuid4().hex[:6]}", password="pw")
    profile = PortalUserProfile.objects.create(user=user, customer=customer)
    profile.customers.add(customer)
    if perms:
        user.user_permissions.add(*Permission.objects.filter(codename__in=perms))
    return user


def _client(user) -> APIClient:
    c = APIClient()
    c.force_authenticate(user=user)
    return c


def _customer(suffix="a"):
    return Customer.objects.create(name=f"ContrattiAPI_{suffix}")


def _device(customer, suffix="a", vendor="Biotron"):
    site_status = SiteStatus.objects.get_or_create(key="contracts_api_ss", defaults={"label": "Active"})[0]
    device_status = DeviceStatus.objects.get_or_create(name="Attivo_contracts_api")[0]
    device_type = DeviceType.objects.get_or_create(name="Modalita_contracts_api")[0]
    site = Site.objects.create(customer=customer, name=f"HQ_{suffix}", status=site_status)
    return Device.objects.create(
        customer=customer, site=site, type=device_type, status=device_status,
        model="CT 64", serial_number=f"SN-{suffix}-{uuid.uuid4().hex[:6]}", vendor=vendor,
    )


def _contract(customer, **kw):
    data = dict(
        customer=customer, code=f"C-{uuid.uuid4().hex[:6]}", title="Contratto",
        status=ContractStatus.ATTIVO, start_date=date(2026, 1, 1), end_date=date(2026, 12, 31),
        total_value="1000.00",
    )
    data.update(kw)
    return Contract.objects.create(**data)


def _payload(customer, **kw):
    data = {
        "code": f"C-{uuid.uuid4().hex[:6]}",
        "title": "Assistenza annuale",
        "customer": customer.id,
        "contract_type": "assistenza",
        "start_date": "2026-01-01",
        "end_date": "2026-12-31",
        "status": "attivo",
        "company": "Biotron",
    }
    data.update(kw)
    return data


# ─── Permessi ────────────────────────────────────────────────────────────────

def test_list_requires_view_contract():
    assert _client(_internal_user()).get("/api/contracts/").status_code == 403
    assert _client(_internal_user(["view_contract"])).get("/api/contracts/").status_code == 200


def test_portal_user_forbidden():
    customer = _customer("portal")
    user = _portal_user(customer, ["view_contract", "view_seller"])
    client = _client(user)
    session = client.session
    session["ambito"] = "portal"
    session.save()
    client.cookies["sessionid"] = session.session_key

    assert client.get("/api/contracts/").status_code == 403
    assert client.get("/api/sellers/").status_code == 403


# ─── Creazione e validazioni ─────────────────────────────────────────────────

def test_create_contract_without_devices():
    customer = _customer()
    client = _client(_internal_user(ALL_CONTRACT_PERMS))

    resp = client.post("/api/contracts/", _payload(customer), format="json")
    assert resp.status_code == 201, resp.data
    assert resp.data["devices"] == []

    resp = client.post("/api/contracts/", _payload(customer, devices=[]), format="json")
    assert resp.status_code == 201, resp.data
    assert resp.data["devices"] == []


def test_create_requires_company():
    client = _client(_internal_user(ALL_CONTRACT_PERMS))
    payload = _payload(_customer())
    payload.pop("company")
    resp = client.post("/api/contracts/", payload, format="json")
    assert resp.status_code == 400
    assert resp.data["company"] == ["Scegli la società."]


def test_create_rejects_company_not_in_list():
    client = _client(_internal_user(ALL_CONTRACT_PERMS))
    resp = client.post("/api/contracts/", _payload(_customer(), company="Acme"), format="json")
    assert resp.status_code == 400
    assert resp.data["company"] == ["Scegli una società dall'elenco Vendor."]


def test_create_with_listed_company():
    client = _client(_internal_user(ALL_CONTRACT_PERMS))
    resp = client.post("/api/contracts/", _payload(_customer(), company="Philips"), format="json")
    assert resp.status_code == 201, resp.data
    assert resp.data["company"] == "Philips"
    assert "company_label" not in resp.data


def test_update_keeps_removed_company():
    from core.app_settings import set_settings

    contract = _contract(_customer(), company="Medical Imaging")
    set_settings({"general.vendors": "Biotron\nPhilips"})
    client = _client(_internal_user(ALL_CONTRACT_PERMS))
    url = f"/api/contracts/{contract.id}/"

    resp = client.patch(url, {"title": "Nuovo"}, format="json")
    assert resp.status_code == 200, resp.data
    assert resp.data["company"] == "Medical Imaging"
    assert client.patch(url, {"company": "Medical Imaging"}, format="json").status_code == 200
    resp = client.patch(url, {"company": "Acme"}, format="json")
    assert resp.status_code == 400
    assert resp.data["company"] == ["Scegli una società dall'elenco Vendor."]


def test_filter_by_company_name():
    customer = _customer()
    philips = _contract(customer, company="Philips")
    _contract(customer, company="Biotron")
    client = _client(_internal_user(["view_contract"]))

    resp = client.get("/api/contracts/?company=Philips")
    assert [r["id"] for r in resp.data["results"]] == [philips.id]
    resp = client.get("/api/contracts/?company=3")
    assert resp.status_code == 200
    assert resp.data["results"] == []


def test_stats_filter_by_company_name():
    customer = _customer()
    _contract(customer, company="Philips")
    _contract(customer, company="Biotron")
    _contract(customer, company="Biotron")
    client = _client(_internal_user(["view_contract"]))
    resp = client.get("/api/contracts/stats/?company=Biotron")
    assert resp.status_code == 200, resp.data
    assert sum(resp.data["by_status"].values()) == 2


def test_ordering_by_company():
    customer = _customer()
    _contract(customer, company="Philips")
    _contract(customer, company="Biotron")
    _contract(customer, company="Medical Imaging")
    client = _client(_internal_user(["view_contract"]))
    resp = client.get("/api/contracts/?ordering=company")
    assert [r["company"] for r in resp.data["results"]] == ["Biotron", "Medical Imaging", "Philips"]


def test_create_contract_with_devices():
    customer = _customer()
    d1 = _device(customer, "d1")
    client = _client(_internal_user(ALL_CONTRACT_PERMS))

    resp = client.post("/api/contracts/", _payload(customer, devices=[d1.id]), format="json")
    assert resp.status_code == 201, resp.data
    assert resp.data["devices"] == [d1.id]
    assert resp.data["devices_detail"][0]["id"] == d1.id
    assert resp.data["devices_detail"][0]["serial_number"] == d1.serial_number


def test_device_of_other_customer_rejected():
    customer = _customer("mine")
    other = _customer("other")
    foreign = _device(other, "foreign")
    client = _client(_internal_user(ALL_CONTRACT_PERMS))

    resp = client.post("/api/contracts/", _payload(customer, devices=[foreign.id]), format="json")
    assert resp.status_code == 400
    assert "devices" in resp.data
    assert not Contract.objects.exists()


def test_end_before_start_rejected():
    customer = _customer()
    client = _client(_internal_user(ALL_CONTRACT_PERMS))

    resp = client.post(
        "/api/contracts/", _payload(customer, start_date="2026-06-01", end_date="2026-05-31"), format="json",
    )
    assert resp.status_code == 400
    assert "end_date" in resp.data


@pytest.mark.parametrize("days, ok", [(0, False), (366, False), (365, True), (1, True)])
def test_reminder_days_bounds(days, ok):
    customer = _customer()
    client = _client(_internal_user(ALL_CONTRACT_PERMS))

    resp = client.post("/api/contracts/", _payload(customer, reminder_days=days), format="json")
    assert (resp.status_code == 201) is ok, resp.data
    if not ok:
        assert "reminder_days" in resp.data


def test_auto_renew_not_in_payload():
    customer = _customer()
    c = _contract(customer)
    data = _client(_internal_user(["view_contract"])).get(f"/api/contracts/{c.id}/").data
    assert "auto_renew" not in data and "notice_days" not in data and "notice_deadline" not in data


# ─── Valore economico ────────────────────────────────────────────────────────

def test_total_value_hidden_without_perm():
    customer = _customer()
    c = _contract(customer)

    client = _client(_internal_user(["view_contract"]))
    item = client.get("/api/contracts/").data["results"][0]
    assert "total_value" not in item
    assert "total_value" not in client.get(f"/api/contracts/{c.id}/").data

    client = _client(_internal_user(["view_contract", "view_contract_value"]))
    assert client.get(f"/api/contracts/{c.id}/").data["total_value"] == "1000.00"


def test_total_value_not_writable_without_perm():
    customer = _customer()
    c = _contract(customer)
    client = _client(_internal_user(["view_contract", "change_contract"]))

    resp = client.patch(f"/api/contracts/{c.id}/", {"total_value": "999.00"}, format="json")
    assert resp.status_code == 200, resp.data
    c.refresh_from_db()
    assert str(c.total_value) == "1000.00"


# ─── Campi calcolati e filtri ────────────────────────────────────────────────

def test_expiry_state_and_reminder_date_in_payload():
    customer = _customer()
    today = timezone.localdate()
    end = today + timedelta(days=60)
    c = _contract(customer, start_date=today - timedelta(days=300), end_date=end, reminder_days=90)

    data = _client(_internal_user(["view_contract"])).get(f"/api/contracts/{c.id}/").data
    assert data["reminder_date"] == (end - timedelta(days=90)).isoformat()
    assert data["expiry_state"] == "renew"
    assert data["status_label"] == "Attivo"


def test_year_filter():
    customer = _customer()
    inside = _contract(customer, start_date=date(2025, 1, 1), end_date=date(2027, 12, 31))
    outside = _contract(customer, start_date=date(2023, 1, 1), end_date=date(2024, 12, 31))

    resp = _client(_internal_user(["view_contract"])).get("/api/contracts/?year=2026")
    assert resp.status_code == 200
    ids = {row["id"] for row in resp.data["results"]}
    assert inside.id in ids
    assert outside.id not in ids


# ─── Documento PDF ───────────────────────────────────────────────────────────

def test_document_upload_download_delete(settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    customer = _customer()
    c = _contract(customer)
    client = _client(_internal_user(ALL_CONTRACT_PERMS + ["view_contract_value"]))
    url = f"/api/contracts/{c.id}/document/"

    pdf = SimpleUploadedFile("contratto.pdf", b"%PDF-1.4 minimal test content", content_type="application/pdf")
    resp = client.post(url, {"file": pdf}, format="multipart")
    assert resp.status_code == 201, resp.data
    assert resp.data["document_filename"] == "contratto.pdf"
    assert resp.data["document_url"].endswith(url)

    resp = client.get(url)
    assert resp.status_code == 200
    assert resp["Content-Type"] == "application/pdf"
    assert "contratto.pdf" in resp["Content-Disposition"]

    resp = client.delete(url)
    assert resp.status_code == 204
    c.refresh_from_db()
    assert not c.document
    assert c.document_original_filename == ""


def test_document_requires_value_perm(settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    customer = _customer()
    c = _contract(customer)
    url = f"/api/contracts/{c.id}/document/"
    admin = _client(_internal_user(ALL_CONTRACT_PERMS + ["view_contract_value"]))
    pdf = SimpleUploadedFile("contratto.pdf", b"%PDF-1.4 minimal test content", content_type="application/pdf")
    assert admin.post(url, {"file": pdf}, format="multipart").status_code == 201

    client = _client(_internal_user(ALL_CONTRACT_PERMS))
    assert client.get(url).status_code == 403
    pdf2 = SimpleUploadedFile("altro.pdf", b"%PDF-1.4 minimal test content", content_type="application/pdf")
    assert client.post(url, {"file": pdf2}, format="multipart").status_code == 403
    assert client.delete(url).status_code == 403
    c.refresh_from_db()
    assert c.document_original_filename == "contratto.pdf"

    item = client.get(f"/api/contracts/{c.id}/").data
    assert "document_url" not in item and "document_filename" not in item


# ─── Soft delete / restore ───────────────────────────────────────────────────

def test_soft_delete_and_restore():
    customer = _customer()
    c = _contract(customer)
    client = _client(_internal_user(ALL_CONTRACT_PERMS))

    assert client.delete(f"/api/contracts/{c.id}/").status_code == 204
    c.refresh_from_db()
    assert c.deleted_at is not None

    assert client.post(f"/api/contracts/{c.id}/restore/").status_code in (200, 204)
    c.refresh_from_db()
    assert c.deleted_at is None


# ─── Venditori ───────────────────────────────────────────────────────────────

def test_sellers_crud_and_user_link():
    from core.testing import make_archie_user
    linked = make_archie_user(username=f"venditore_{uuid.uuid4().hex[:6]}", password="pw")
    client = _client(_internal_user(["view_seller", "add_seller", "change_seller", "delete_seller"]))

    resp = client.post(
        "/api/sellers/", {"name": "Mario Rossi", "email": "mario@example.com", "user": linked.id}, format="json",
    )
    assert resp.status_code == 201, resp.data
    assert resp.data["user_username"] == linked.username
    seller_id = resp.data["id"]

    resp = client.patch(f"/api/sellers/{seller_id}/", {"phone": "0511234567"}, format="json")
    assert resp.status_code == 200
    assert resp.data["phone"] == "0511234567"

    resp = client.get("/api/sellers/?search=Mario")
    assert [row["id"] for row in resp.data["results"]] == [seller_id]

    assert client.delete(f"/api/sellers/{seller_id}/").status_code == 204
    assert Seller.objects.get(pk=seller_id).deleted_at is not None


def test_ordering_by_total_value_ignored_without_perm():
    customer = _customer()
    # end_date crescente con valore decrescente: l'ordinamento di default
    # (end_date) e quello per -total_value darebbero sequenze opposte.
    a = _contract(customer, end_date=date(2026, 6, 30), total_value="100.00")
    b = _contract(customer, end_date=date(2026, 9, 30), total_value="500.00")
    c = _contract(customer, end_date=date(2026, 12, 31), total_value="900.00")

    resp = _client(_internal_user(["view_contract"])).get("/api/contracts/?ordering=-total_value")
    assert resp.status_code == 200
    assert [row["id"] for row in resp.data["results"]] == [a.id, b.id, c.id]

    resp = _client(_internal_user(["view_contract", "view_contract_value"])).get(
        "/api/contracts/?ordering=-total_value",
    )
    assert [row["id"] for row in resp.data["results"]] == [c.id, b.id, a.id]


@pytest.mark.parametrize("year", ["10000", "0", "-1"])
def test_year_filter_out_of_range_rejected(year):
    resp = _client(_internal_user(["view_contract"])).get(f"/api/contracts/?year={year}")
    assert resp.status_code == 400


# ─── Audit: il valore economico non finisce mai nei log ──────────────────────

def test_audit_never_contains_total_value():
    import json

    from audit.models import AuditEvent
    from django.contrib.contenttypes.models import ContentType

    customer = _customer("audit")
    client = _client(_internal_user(ALL_CONTRACT_PERMS + ["view_contract_value"]))

    resp = client.post("/api/contracts/", _payload(customer, total_value="98765.43"), format="json")
    assert resp.status_code == 201, resp.data
    contract_id = resp.data["id"]

    resp = client.patch(f"/api/contracts/{contract_id}/", {"total_value": "45678.91"}, format="json")
    assert resp.status_code == 200, resp.data

    events = AuditEvent.objects.filter(
        content_type=ContentType.objects.get_for_model(Contract), object_id=str(contract_id),
    )
    assert events.filter(action="create").exists()
    update = events.get(action="update")
    # La modifica è registrata, ma mascherata.
    assert update.changes["total_value"] == {"from": "••••", "to": "••••"}

    for ev in events:
        dump = json.dumps({"changes": ev.changes, "metadata": ev.metadata}, ensure_ascii=False)
        for needle in ("98765", "45678"):
            assert needle not in dump


# ─── Barriera Portal/Archie sulle action dei mixin core ──────────────────────

def _portal_session_client(user) -> APIClient:
    client = _client(user)
    session = client.session
    session["ambito"] = "portal"
    session.save()
    client.cookies["sessionid"] = session.session_key
    return client


@pytest.mark.parametrize("resource,model_name", [("contracts", "contract"), ("sellers", "seller")])
def test_portal_user_forbidden_on_restore_and_purge(resource, model_name):
    customer = _customer(f"portal_{resource}")
    if resource == "contracts":
        obj = _contract(customer, deleted_at=timezone.now())
    else:
        obj = Seller.objects.create(name="Venditore cestinato", deleted_at=timezone.now())
    perms = [f"{p}_{model_name}" for p in ("view", "add", "change", "delete")]
    client = _portal_session_client(_portal_user(customer, perms))

    assert client.post(f"/api/{resource}/{obj.id}/restore/").status_code == 403
    assert client.post(f"/api/{resource}/bulk_restore/", {"ids": [obj.id]}, format="json").status_code == 403
    assert client.post(f"/api/{resource}/{obj.id}/purge/").status_code == 403

    obj.refresh_from_db()
    assert obj.deleted_at is not None


# ─── Venditore per i promemoria e dettaglio dei promemoria (fase 2) ──────────

SELLER_PERMS = ["view_seller", "add_seller", "change_seller"]


def test_seller_requires_email_without_user():
    client = _client(_internal_user(SELLER_PERMS))
    resp = client.post("/api/sellers/", {"name": "Giulia Neri"}, format="json")
    assert resp.status_code == 400
    assert "email" in resp.data
    assert client.post("/api/sellers/", {"name": "Giulia Neri", "email": "g@studioneri.it"}, format="json").status_code == 201


def test_seller_rejects_portal_only_or_inactive_user():
    portal = User.objects.create_user(username=f"solo_portal_{uuid.uuid4().hex[:6]}", password="pw", email="p@x.it")
    client = _client(_internal_user(SELLER_PERMS))
    resp = client.post("/api/sellers/", {"name": "P", "user": portal.id}, format="json")
    assert resp.status_code == 400 and "user" in resp.data
    from core.testing import make_archie_user
    off = make_archie_user(username=f"off_{uuid.uuid4().hex[:6]}", password="pw", email="o@x.it", is_active=False)
    assert client.post("/api/sellers/", {"name": "O", "user": off.id}, format="json").status_code == 400


def test_seller_reminder_email_prefers_user_email():
    from core.testing import make_archie_user
    u = make_archie_user(username=f"lu_{uuid.uuid4().hex[:6]}", password="pw", email="Luca@Biotron.it")
    client = _client(_internal_user(SELLER_PERMS))
    resp = client.post("/api/sellers/", {"name": "Luca", "email": "vecchia@x.it", "user": u.id}, format="json")
    assert resp.status_code == 201, resp.data
    assert resp.data["reminder_email"] == "luca@biotron.it"
    manual = client.post("/api/sellers/", {"name": "Giulia", "email": "g@x.it"}, format="json").data
    assert manual["reminder_email"] == "g@x.it"


def test_contract_detail_reminders_states():
    from unittest import mock

    from contracts.models import ContractReminder
    from core.app_settings import set_settings
    set_settings({"contracts.reminder_emails": "contratti@biotron.it"})
    customer = _customer()
    seller = Seller.objects.create(name="Giulia Neri", email="g@x.it")
    c = _contract(customer, end_date=date(2026, 12, 31), reminder_days=60, seller=seller)
    ContractReminder.objects.create(contract=c, due_on=date(2026, 11, 1), ok=True, to="g@x.it")
    ContractReminder.objects.create(contract=c, due_on=date(2026, 11, 11), ok=False, error="SMTP giù")
    with mock.patch("contracts.api.timezone.localdate", return_value=date(2026, 11, 20)):
        data = _client(_internal_user(["view_contract"])).get(f"/api/contracts/{c.id}/").data
    r = data["reminders"]
    assert r["every"] == 10 and r["to"] == ["g@x.it"] and r["cc"] == ["contratti@biotron.it"] and r["seller_kind"] == "manual"
    assert r["dates"][:4] == [
        {"date": "2026-11-01", "state": "sent", "error": None},
        {"date": "2026-11-11", "state": "failed", "error": "SMTP giù"},
        {"date": "2026-11-21", "state": "next", "error": None},
        {"date": "2026-12-01", "state": "planned", "error": None},
    ]
    assert r["dates"][-1] == {"date": "2026-12-31", "state": "planned", "error": None}


def test_contract_detail_reminders_seller_kind_user_and_none():
    from core.testing import make_archie_user
    customer = _customer()
    u = make_archie_user(username=f"k_{uuid.uuid4().hex[:6]}", password="pw", email="k@x.it")
    with_user = _contract(customer, seller=Seller.objects.create(name="K", user=u))
    without = _contract(customer)
    client = _client(_internal_user(["view_contract"]))
    assert client.get(f"/api/contracts/{with_user.id}/").data["reminders"]["seller_kind"] == "user"
    assert client.get(f"/api/contracts/{without.id}/").data["reminders"]["seller_kind"] is None


def test_contract_list_has_no_reminders_field():
    customer = _customer()
    _contract(customer)
    row = _client(_internal_user(["view_contract"])).get("/api/contracts/").data["results"][0]
    assert "reminders" not in row


def test_defaults_gives_reminder_days_from_settings():
    from core.app_settings import set_settings
    client = _client(_internal_user(["view_contract", "add_contract"]))
    assert client.get("/api/contracts/defaults/").data == {"reminder_days": 90}
    set_settings({"contracts.reminder_default_days": 60})
    assert client.get("/api/contracts/defaults/").data == {"reminder_days": 60}


def test_legacy_seller_without_email_can_be_deactivated():
    s = Seller.objects.create(name="Vecchio venditore", email="")
    client = _client(_internal_user(SELLER_PERMS))
    resp = client.patch(f"/api/sellers/{s.id}/", {"is_active": False}, format="json")
    assert resp.status_code == 200, resp.data


def test_legacy_portal_user_link_does_not_block_other_edits():
    portal = User.objects.create_user(username=f"vecchio_portal_{uuid.uuid4().hex[:6]}", password="pw", email="p@x.it")
    s = Seller.objects.create(name="Collegato al Portal", user=portal)
    client = _client(_internal_user(SELLER_PERMS))
    assert client.patch(f"/api/sellers/{s.id}/", {"phone": "051 123"}, format="json").status_code == 200
    # Cambiare utente ricontrolla la regola.
    other = User.objects.create_user(username=f"altro_portal_{uuid.uuid4().hex[:6]}", password="pw")
    assert client.patch(f"/api/sellers/{s.id}/", {"user": other.id}, format="json").status_code == 400


# ─── Device seguiti (spec Device in Archie, 2026-11-21) ─────────────────────

def test_contract_rejects_new_unfollowed_device():
    customer = _customer("unf")
    dev = _device(customer, "unf", vendor="")
    client = _client(_internal_user(ALL_CONTRACT_PERMS))
    resp = client.post("/api/contracts/", _payload(customer, devices=[dev.id]), format="json")
    assert resp.status_code == 400
    assert resp.data["devices"] == [f"Dispositivi non seguiti in Archie: [{dev.id}]."]


def test_contract_filter_by_device():
    customer = _customer("flt")
    d1, d2 = _device(customer, "f1"), _device(customer, "f2")
    c1 = _contract(customer)
    c1.devices.set([d1])
    _contract(customer).devices.set([d2])
    resp = _client(_internal_user(["view_contract"])).get(f"/api/contracts/?device={d1.id}")
    assert [r["id"] for r in resp.data["results"]] == [c1.id]


def test_contract_keeps_device_that_lost_vendor():
    customer = _customer("lost")
    dev = _device(customer, "lost")
    contract = _contract(customer)
    contract.devices.set([dev])
    Device.objects.filter(pk=dev.pk).update(vendor="")
    client = _client(_internal_user(ALL_CONTRACT_PERMS))
    resp = client.patch(f"/api/contracts/{contract.id}/", {"title": "Nuovo", "devices": [dev.id]}, format="json")
    assert resp.status_code == 200, resp.data
    assert [d["id"] for d in client.get(f"/api/contracts/{contract.id}/").data["devices_detail"]] == [dev.id]
