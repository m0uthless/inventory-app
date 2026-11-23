"""Rapportino firmato = bloccato; mai eliminato definitivamente (spec 2026-11-23, task 4)."""
from __future__ import annotations

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone

from device.models import Device
from inventory.models import Inventory
from maintenance.models import MaintenanceEvent, MaintenancePlan, MaintenanceReport, Tech
from maintenance.tests.test_signed_report import (  # noqa: F401  (fixture w e autouse media)
    URL, _client, _payload, _user, media, w,
)

pytestmark = pytest.mark.django_db
LOCK = {"detail": "Rapportino firmato: non si modifica."}
BASE = "/api/maintenance-events"


def _su_client():
    u = _user()
    u.is_superuser = True
    u.save(update_fields=["is_superuser"])
    return _client(u)


def _sign(w, c=None, **kw):
    r = (c or _client(_user())).post(URL, _payload(w, **kw), format="json")
    assert r.status_code == 201, r.data
    return MaintenanceEvent.objects.get(pk=r.data["id"])


def _plain(w):
    return MaintenanceEvent.objects.create(plan=w["iplan"], inventory=w["inv"], performed_at=w["today"], result="ok", tech=w["tech"])


def _trash(*objs):
    now = timezone.now()
    for o in objs:
        type(o).objects.filter(pk=o.pk).update(deleted_at=now)


def test_patch_signed_rejected(w):
    ev = _sign(w)
    c = _su_client()
    other = Tech.objects.create(first_name="A", last_name="B", email="a@example.com")
    pdf = SimpleUploadedFile("x.pdf", b"%PDF-1.4 x", content_type="application/pdf")
    for body, fmt in (
        ({"notes": "x"}, "json"), ({"result": "ko"}, "json"), ({"tech": other.id}, "json"),
        ({"tech": None}, "json"), ({"performed_at": "2020-01-01"}, "json"), ({"pdf_file": pdf}, "multipart"),
    ):
        r = c.patch(f"{BASE}/{ev.id}/", body, format=fmt)
        assert r.status_code == 409, (body, r.data)
        assert r.json() == LOCK
    ev.refresh_from_db()
    assert ev.notes != "x" and ev.result == "ok"


def test_upload_delete_pdf_set_not_planned_reset_rejected(w):
    ev = _sign(w)
    c = _su_client()
    pdf = SimpleUploadedFile("x.pdf", b"%PDF-1.4 x", content_type="application/pdf")
    for r in (
        c.post(f"{BASE}/{ev.id}/upload-pdf/", {"pdf_file": pdf}, format="multipart"),
        c.delete(f"{BASE}/{ev.id}/delete-pdf/"),
        c.patch(f"{BASE}/{ev.id}/set-not-planned/"),
        c.post(f"{BASE}/{ev.id}/reset/"),
    ):
        assert r.status_code == 409, r.data
        assert r.json() == LOCK
    ev.refresh_from_db()
    assert ev.pdf_file and ev.result == "ok" and MaintenanceReport.objects.filter(event=ev).exists()


def test_soft_delete_and_restore_keep_lock(w):
    ev = _sign(w)
    number = ev.report.number
    c = _su_client()
    assert c.delete(f"{BASE}/{ev.id}/").status_code == 204
    ev.refresh_from_db()
    assert ev.deleted_at is not None
    assert c.get(f"{BASE}/?only_deleted=1").json()["results"][0]["id"] == ev.id
    assert c.post(f"{BASE}/{ev.id}/restore/").status_code == 200
    ev.refresh_from_db()
    assert ev.deleted_at is None and ev.report.number == number
    assert c.patch(f"{BASE}/{ev.id}/", {"notes": "x"}, format="json").status_code == 409
    c.delete(f"{BASE}/{ev.id}/")
    r = c.post(f"{BASE}/bulk_restore/", {"ids": [ev.id]}, format="json")
    assert r.status_code == 200 and r.data["restored"] == [ev.id]
    ev.refresh_from_db()
    assert ev.deleted_at is None and ev.report.number == number


@pytest.mark.parametrize("kind", ["plan", "tech", "inventory", "device"])
def test_purge_blocked_everywhere(w, kind):
    """Un firmato nel Cestino blocca il purge (singolo e bulk) del genitore: nulla si cancella."""
    if kind == "device":
        ev = _sign(w, plan=w["dplan"].id, inventory=None, device=w["dev"].id)
        parent, path, label = w["dev"], "devices", "dati collegati"
    else:
        ev = _sign(w)
        parent = {"plan": w["iplan"], "tech": w["tech"], "inventory": w["inv"]}[kind]
        path = {"plan": "maintenance-plans", "tech": "techs", "inventory": "inventories"}[kind]
        label = "rapportini firmati"
    _trash(ev, parent)
    c = _su_client()

    r = c.post(f"/api/{path}/{parent.pk}/purge/")
    assert r.status_code == 409, r.data
    assert label in r.data["detail"]
    assert r.data["blocked"] == [{"label": label, "count": 1}]

    r = c.post(f"/api/{path}/bulk_purge/", {"ids": [parent.pk]}, format="json")
    assert r.status_code == 200 and r.data["purged"] == [] and r.data["blocked_count"] == 1
    assert label in r.data["blocked"][0]["reason"]

    assert type(parent).objects.filter(pk=parent.pk).exists()
    assert MaintenanceEvent.objects.filter(pk=ev.pk).exists() and MaintenanceReport.objects.filter(event=ev).exists()


def test_signed_event_itself_is_never_purgeable(w):
    from core.purge_policy import get_purge_blockers, try_purge_instance
    ev = _sign(w)
    _trash(ev)
    ev.refresh_from_db()
    assert get_purge_blockers(ev) == [{"label": "rapportini firmati", "count": 1}]
    ok, reason, _ = try_purge_instance(ev)
    assert not ok and "rapportini firmati" in reason
    assert MaintenanceEvent.objects.filter(pk=ev.pk).exists()


def test_unsigned_purge_still_cascades_trashed_events(w):
    """Senza firmati il comportamento resta quello di oggi: eventi cestinati spariscono col piano."""
    ev = _plain(w)
    _trash(ev, w["iplan"])
    r = _su_client().post(f"/api/maintenance-plans/{w['iplan'].pk}/purge/")
    assert r.status_code == 204, r.data
    assert not MaintenanceEvent.objects.filter(pk=ev.pk).exists()


def test_unsigned_unchanged(w):
    ev = _plain(w)
    c = _su_client()
    assert c.patch(f"{BASE}/{ev.id}/", {"notes": "ok"}, format="json").status_code == 200
    pdf = SimpleUploadedFile("x.pdf", b"%PDF-1.4 x", content_type="application/pdf")
    assert c.post(f"{BASE}/{ev.id}/upload-pdf/", {"pdf_file": pdf}, format="multipart").status_code == 200
    assert c.delete(f"{BASE}/{ev.id}/delete-pdf/").status_code == 200
    assert c.patch(f"{BASE}/{ev.id}/set-not-planned/").status_code == 200
    assert c.post(f"{BASE}/{ev.id}/reset/").status_code == 204
    assert not MaintenanceEvent.objects.filter(pk=ev.pk).exists()


def test_serializer_report_field_and_filter(w):
    signed = _sign(w)
    plain = _plain(w)
    c = _su_client()
    r = c.get(f"{BASE}/{signed.id}/")
    assert set(r.data["report"]) == {"company", "company_label", "number", "signed_at", "customer_signer_name"}
    assert c.get(f"{BASE}/{plain.id}/").data["report"] is None
    ids = lambda q: {e["id"] for e in c.get(f"{BASE}/{q}").json()["results"]}  # noqa: E731
    assert ids("?signed=true") == {signed.id}
    assert ids("?signed=false") == {plain.id}
    assert ids("") == {signed.id, plain.id}
