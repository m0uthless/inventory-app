"""PO per area: visibilità e modifica come i piani di manutenzione."""
import uuid

import pytest
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from attendance.models import LeaveArea
from core.models import UserProfile
from core.testing import make_archie_user
from purchaseorders.models import PurchaseOrderDocument, PurchaseOrderEntry
from purchaseorders.visibility import can_edit_po, visible_po_q

pytestmark = pytest.mark.django_db

URL = "/api/purchase-order-entries/"


def _area(label):
    return LeaveArea.objects.create(key=f"a_{uuid.uuid4().hex[:6]}", label=label)


def _client(area=None, *extra, with_all=False):
    u = make_archie_user(username=f"p_{uuid.uuid4().hex[:6]}", password="pw")
    perms = Permission.objects.filter(content_type__app_label="purchaseorders")
    if not with_all:
        perms = perms.exclude(codename="view_all_areas")
    u.user_permissions.add(*perms)
    p, _ = UserProfile.objects.get_or_create(user=u)
    p.leave_area = area
    p.save(update_fields=["leave_area"])
    u = get_user_model().objects.get(pk=u.pk)
    c = APIClient()
    c.force_authenticate(user=u)
    c.user = u
    return c


def _po(area=None, desc="x", amount="100.00", **kw):
    return PurchaseOrderEntry.objects.create(
        offer_date="2026-03-01", description=desc, client_name="Cli", amount=amount, area=area, **kw,
    )


@pytest.fixture
def world():
    bo, rn = _area("Bologna"), _area("Romagna")
    return {
        "bo": bo, "rn": rn,
        "p_bo": _po(bo, "bo", "10.00"), "p_rn": _po(rn, "rn", "20.00"), "p_none": _po(None, "none", "40.00"),
    }


def _ids(c, qs=""):
    r = c.get(f"{URL}?page_size=100&{qs}")
    assert r.status_code == 200, r.content
    return {x["id"] for x in r.json()["results"]}


def test_user_with_area_sees_own_and_unassigned(world):
    c = _client(world["bo"])
    assert _ids(c) == {world["p_bo"].id, world["p_none"].id}


def test_view_all_areas_perm_sees_all(world):
    c = _client(world["bo"], with_all=True)
    assert _ids(c) == {world["p_bo"].id, world["p_rn"].id, world["p_none"].id}


def test_user_without_area_sees_all(world):
    c = _client(None)
    assert _ids(c) == {world["p_bo"].id, world["p_rn"].id, world["p_none"].id}


def test_visibility_helpers(world):
    c = _client(world["bo"])
    assert can_edit_po(c.user, world["p_bo"]) and can_edit_po(c.user, world["p_none"])
    assert not can_edit_po(c.user, world["p_rn"])
    assert PurchaseOrderEntry.objects.filter(visible_po_q(None)).count() == 3


def test_other_area_po_is_404_on_detail_documents_advance(world):
    c = _client(world["bo"])
    p = world["p_rn"]
    doc = PurchaseOrderDocument.objects.create(entry=p, kind="offer", file=SimpleUploadedFile("a.pdf", b"%PDF-1.4"))
    assert c.get(f"{URL}{p.id}/").status_code == 404
    assert c.get(f"{URL}{p.id}/documents/").status_code == 404
    assert c.get(f"{URL}{p.id}/documents/{doc.id}/").status_code == 404
    assert c.post(f"{URL}{p.id}/advance/").status_code == 404
    assert c.post(f"{URL}{p.id}/revert/").status_code == 404


def test_summary_and_totals_exclude_other_areas(world):
    c = _client(world["bo"])
    assert c.get(f"{URL}summary/").json()["total_amount"] == "50.00"
    assert c.get(f"{URL}totals/").json()["amount"] == "50.00"


def test_edit_other_area_po_is_403(world):
    # PO visibile ma di un'altra area: utente senza area? No, è visibile solo con view_all_areas.
    c = _client(world["bo"], with_all=True)
    p = world["p_rn"]
    assert c.patch(f"{URL}{p.id}/", {"notes": "n"}, format="json").status_code == 403
    assert c.post(f"{URL}{p.id}/advance/").status_code == 403
    assert c.post(f"{URL}{p.id}/revert/").status_code == 403
    up = c.post(f"{URL}{p.id}/documents/", {"kind": "offer", "file": SimpleUploadedFile("a.pdf", b"%PDF-1.4 x", content_type="application/pdf")}, format="multipart")
    assert up.status_code == 403
    doc = PurchaseOrderDocument.objects.create(entry=p, kind="offer", file=SimpleUploadedFile("a.pdf", b"%PDF-1.4"))
    assert c.delete(f"{URL}{p.id}/documents/{doc.id}/").status_code == 403
    assert c.delete(f"{URL}{p.id}/").status_code == 403
    p.refresh_from_db()
    assert p.deleted_at is None and p.notes == ""
    # il suo PO si modifica
    assert c.patch(f"{URL}{world['p_bo'].id}/", {"notes": "n"}, format="json").status_code == 200


def test_restore_other_area_po_is_403(world):
    from django.utils import timezone
    c = _client(world["bo"], with_all=True)
    p = world["p_rn"]
    PurchaseOrderEntry.objects.filter(pk=p.pk).update(deleted_at=timezone.now())
    assert c.post(f"{URL}{p.id}/restore/").status_code == 403


def test_create_defaults_to_creator_area(world):
    c = _client(world["bo"])
    body = {"offer_date": "2026-03-01", "description": "n", "client_name": "C", "amount": "5.00", "amount_mode": "fisso"}
    r = c.post(URL, body, format="json")
    assert r.status_code == 201, r.content
    assert r.json()["area"] == world["bo"].id and r.json()["area_label"] == "Bologna"
    r = c.post(URL, {**body, "area": None}, format="json")
    assert r.json()["area"] is None  # scelta esplicita di «senza area»
    r = c.post(URL, {**body, "area": world["rn"].id}, format="json")
    assert r.json()["area"] == world["rn"].id


def test_area_filter_param(world):
    c = _client(None)
    assert _ids(c, f"area={world['bo'].id}") == {world["p_bo"].id}
    assert _ids(c, "area=none") == {world["p_none"].id}


def test_trash_list_respects_area(world):
    from django.utils import timezone
    PurchaseOrderEntry.objects.update(deleted_at=timezone.now())
    c = _client(world["bo"])
    assert _ids(c, "only_deleted=1") == {world["p_bo"].id, world["p_none"].id}


def test_trash_info_hides_other_area_po(world):
    from django.utils import timezone
    PurchaseOrderEntry.objects.update(deleted_at=timezone.now())
    c = _client(world["bo"])
    ids = f"{world['p_rn'].id},{world['p_bo'].id}"
    res = c.get("/api/trash/info/", {"purchase-orders": ids})
    assert res.status_code == 200
    assert set(res.data["purchase-orders"]) == {str(world["p_bo"].id)}


def test_bulk_restore_only_editable(world):
    from django.utils import timezone
    PurchaseOrderEntry.objects.update(deleted_at=timezone.now())
    c = _client(world["bo"], with_all=True)
    r = c.post(f"{URL}bulk_restore/", {"ids": [world["p_bo"].id, world["p_rn"].id, world["p_none"].id]}, format="json")
    assert r.status_code == 200, r.content
    for k in ("p_bo", "p_none"):
        world[k].refresh_from_db()
        assert world[k].deleted_at is None
    world["p_rn"].refresh_from_db()
    assert world["p_rn"].deleted_at is not None
