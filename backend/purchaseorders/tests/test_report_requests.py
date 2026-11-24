"""Richiesta del rapporto d'intervento di un PO (lato ufficio)."""
import datetime
import uuid

import pytest
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.core.files.base import ContentFile
from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient

from attendance.models import LeaveArea
from core.models import UserProfile
from core.testing import make_archie_user
from maintenance.models import MaintenanceReport
from maintenance.tests.test_report_pdf import _png
from notifications.models import Notification, NotificationType
from purchaseorders.models import PurchaseOrderEntry, PurchaseOrderReportRequest

pytestmark = pytest.mark.django_db

URL = "/api/purchase-order-entries/"
_n = iter(range(60000, 70000))


def _client(area=None, username=None, view_all=False):
    u = make_archie_user(username=username or f"u_{uuid.uuid4().hex[:6]}", password="pw")
    u.user_permissions.add(*Permission.objects.filter(content_type__app_label="purchaseorders").exclude(codename="view_all_areas"))
    if view_all:
        u.user_permissions.add(Permission.objects.get(codename="view_all_areas", content_type__app_label="purchaseorders"))
    p, _ = UserProfile.objects.get_or_create(user=u)
    p.leave_area = area
    p.save(update_fields=["leave_area"])
    u = get_user_model().objects.get(pk=u.pk)
    c = APIClient()
    c.force_authenticate(user=u)
    c.user = u
    return c


def _tech(name="tec", **kw):
    return make_archie_user(username=f"{name}_{uuid.uuid4().hex[:5]}", password="pw", first_name="Mario", last_name="Rossi", **kw)


def _po(followed_by=None, area=None, **kw):
    return PurchaseOrderEntry.objects.create(
        offer_date=datetime.date(2026, 11, 1), description="Riparazione", client_name="Biotron",
        purchase_order="PO-77", followed_by=followed_by, area=area, **kw,
    )


def _report(po, **kw):
    data = dict(
        company="biotron", number=next(_n), client_uuid=uuid.uuid4(), intervention_type="contract",
        place="on_site", customer_name="Ospedale", tech_name="Mario", customer_signer_name="Luigi",
        tech_signature=_png("t.png"), customer_signature=_png("c.png"), signed_at=timezone.now(),
        performed_at=datetime.date(2026, 11, 24), purchase_order=po,
    )
    data.update(kw)
    return MaintenanceReport.objects.create(**data)


def _request(c, po):
    return c.post(f"{URL}{po.id}/request-report/")


def test_request_notifies_follower_with_link():
    tech, c = _tech(), _client()
    po = _po(followed_by=tech)
    r = _request(c, po)
    assert r.status_code == 201, r.data
    req = PurchaseOrderReportRequest.objects.get(entry=po)
    assert req.status == "open" and req.assigned_to == tech and req.requested_by == c.user
    n = Notification.objects.get(recipient=tech, notification_type="po_report_request")
    assert n.source_key == str(req.id)
    assert n.link == f"/m/rapportino/po/{req.id}"
    assert n.event_date == timezone.localdate()
    assert n.title == "Rapporto d'intervento da fare"
    assert "PO-77" in n.subtitle


@pytest.mark.parametrize("case,msg", [
    ("nofollower", "Prima scegli chi segue il PO."),
    ("noaccess", "non può entrare in Archie."),
    ("signed", "Il PO ha già un rapportino firmato."),
    ("open", "C'è già una richiesta aperta."),
])
def test_request_refused(case, msg):
    c = _client()
    tech = _tech()
    po = _po(followed_by=tech)
    if case == "nofollower":
        po.followed_by = None
        po.save()
    elif case == "noaccess":
        po.followed_by = get_user_model().objects.create_user(username="noacc", password="x", first_name="Gino", last_name="Neri")
        po.save()
    elif case == "signed":
        _report(po)
    else:
        assert _request(c, po).status_code == 201
    r = _request(c, po)
    assert r.status_code == 400
    assert msg in r.data["detail"]
    if case == "noaccess":
        assert r.data["detail"] == "Gino Neri non può entrare in Archie."


def test_trashed_signed_report_does_not_block():
    tech, c = _tech(), _client()
    po = _po(followed_by=tech)
    _report(po, deleted_at=timezone.now())
    assert _request(c, po).status_code == 201


def test_cancel_removes_notification():
    tech, c = _tech(), _client()
    po = _po(followed_by=tech)
    _request(c, po)
    r = c.post(f"{URL}{po.id}/cancel-report-request/")
    assert r.status_code == 200, r.data
    assert PurchaseOrderReportRequest.objects.get(entry=po).status == "cancelled"
    assert not Notification.objects.filter(notification_type="po_report_request").exists()
    assert c.post(f"{URL}{po.id}/cancel-report-request/").status_code == 400


def test_follower_change_moves_request_and_notification():
    a, b, c = _tech("a"), _tech("b"), _client()
    po = _po(followed_by=a)
    _request(c, po)
    r = c.patch(f"{URL}{po.id}/", {"followed_by": b.id}, format="json")
    assert r.status_code == 200, r.data
    req = PurchaseOrderReportRequest.objects.get(entry=po)
    assert req.status == "open" and req.assigned_to == b
    assert not Notification.objects.filter(recipient=a, notification_type="po_report_request").exists()
    assert Notification.objects.filter(recipient=b, notification_type="po_report_request", source_key=str(req.id)).exists()


def test_follower_to_user_without_access_cancels():
    a, c = _tech("a"), _client()
    noacc = get_user_model().objects.create_user(username="noacc2", password="x")
    po = _po(followed_by=a)
    _request(c, po)
    assert c.patch(f"{URL}{po.id}/", {"followed_by": noacc.id}, format="json").status_code == 200
    assert PurchaseOrderReportRequest.objects.get(entry=po).status == "cancelled"
    assert not Notification.objects.filter(notification_type="po_report_request").exists()


def test_follower_cleared_cancels():
    a, c = _tech("a"), _client()
    po = _po(followed_by=a)
    _request(c, po)
    assert c.patch(f"{URL}{po.id}/", {"followed_by": None}, format="json").status_code == 200
    assert PurchaseOrderReportRequest.objects.get(entry=po).status == "cancelled"
    assert not Notification.objects.filter(notification_type="po_report_request").exists()


def test_trashing_po_cancels():
    a, c = _tech("a"), _client()
    po = _po(followed_by=a)
    _request(c, po)
    assert c.delete(f"{URL}{po.id}/").status_code == 204
    assert PurchaseOrderReportRequest.objects.get(entry=po).status == "cancelled"
    assert not Notification.objects.filter(notification_type="po_report_request").exists()


def test_deactivated_follower_cancels():
    a, c = _tech("a"), _client()
    po = _po(followed_by=a)
    _request(c, po)
    a.is_active = False
    a.save()
    assert PurchaseOrderReportRequest.objects.get(entry=po).status == "cancelled"


def test_report_status_fields_and_filter():
    tech, c = _tech(), _client()
    none_po, req_po, signed_po = _po(), _po(followed_by=tech), _po()
    _request(c, req_po)
    rep = _report(signed_po)
    rows = {row["id"]: row for row in c.get(URL).data["results"]}
    assert rows[none_po.id]["report_status"] is None
    assert rows[none_po.id]["signed_report"] is None and rows[none_po.id]["report_request"] is None
    assert rows[req_po.id]["report_status"] == "requested"
    rq = rows[req_po.id]["report_request"]
    assert rq["assigned_to"] == tech.id and rq["assigned_to_name"] == "Mario Rossi"
    assert rq["requested_by_name"] and rq["requested_at"] and rq["id"]
    assert rows[signed_po.id]["report_status"] == "signed"
    sr = rows[signed_po.id]["signed_report"]
    assert sr["id"] == rep.id and sr["company"] == "biotron" and sr["company_label"] == "Biotron S.p.A."
    assert sr["number"] == rep.number and sr["customer_signer_name"] == "Luigi" and sr["signed_at"]
    assert sr["pdf_url"].endswith(f"/api/purchase-order-entries/{signed_po.id}/signed-report/pdf/")

    def ids(v):
        return {row["id"] for row in c.get(URL, {"report": v}).data["results"]}
    assert ids("signed") == {signed_po.id}
    assert ids("requested") == {req_po.id}
    assert ids("none") == {none_po.id}


def test_signed_report_in_trash_counts_as_absent():
    po = _po()
    _report(po, deleted_at=timezone.now())
    row = _client().get(f"{URL}{po.id}/").data
    assert row["report_status"] is None and row["signed_report"] is None


def test_has_trashed_report_flag():
    trashed_only, active_too, none = _po(), _po(), _po()
    _report(trashed_only, deleted_at=timezone.now())
    _report(active_too, deleted_at=timezone.now())
    _report(active_too)
    c = _client()
    flags = {r["id"]: r["has_trashed_report"] for r in c.get(URL).data["results"]}
    assert flags[trashed_only.id] is True
    assert flags[active_too.id] is False  # ne ha uno attivo: niente da ripristinare
    assert flags[none.id] is False
    assert c.get(f"{URL}{trashed_only.id}/").data["has_trashed_report"] is True


def test_only_editors_request_and_cancel():
    bo = LeaveArea.objects.create(key="bo_t", label="Bologna")
    rn = LeaveArea.objects.create(key="rn_t", label="Romagna")
    tech = _tech()
    po = _po(followed_by=tech, area=bo)
    other = _client(rn, view_all=True)
    assert _request(other, po).status_code == 403
    assert _request(_client(bo), po).status_code == 201
    assert other.post(f"{URL}{po.id}/cancel-report-request/").status_code == 403


def test_refresh_notifications_leaves_new_types_alone():
    tech, c = _tech(), _client()
    po = _po(followed_by=tech)
    _request(c, po)
    call_command("refresh_notifications")
    assert Notification.objects.filter(notification_type=NotificationType.PO_REPORT_REQUEST, recipient=tech).count() == 1


def test_signed_report_pdf_trash_restore():
    po = _po()
    rep = _report(po)
    rep.pdf_file.save("r.pdf", ContentFile(b"%PDF-1.4 x"), save=True)
    c = _client()
    r = c.get(f"{URL}{po.id}/signed-report/pdf/")
    assert r.status_code == 200 and r["Content-Type"] == "application/pdf"
    assert c.post(f"{URL}{po.id}/signed-report/trash/").status_code == 200
    rep.refresh_from_db()
    assert rep.deleted_at is not None
    assert c.get(f"{URL}{po.id}/signed-report/pdf/").status_code == 404
    assert c.post(f"{URL}{po.id}/signed-report/trash/").status_code == 404
    # nuovo rapportino attivo: il ripristino del vecchio è bloccato
    new = _report(po)
    r = c.post(f"{URL}{po.id}/signed-report/restore/")
    assert r.status_code == 409
    new.deleted_at = timezone.now()
    new.save()
    # ora ce n'è uno solo nel Cestino per volta? ripristina il più recente
    assert c.post(f"{URL}{po.id}/signed-report/restore/").status_code == 200
    assert MaintenanceReport.objects.filter(purchase_order=po, deleted_at__isnull=True).count() == 1


def test_signed_report_actions_respect_area():
    bo = LeaveArea.objects.create(key="bo_t2", label="Bologna")
    rn = LeaveArea.objects.create(key="rn_t2", label="Romagna")
    po = _po(area=bo)
    _report(po)
    assert _client(rn, view_all=True).post(f"{URL}{po.id}/signed-report/trash/").status_code == 403
    assert _client(bo).post(f"{URL}{po.id}/signed-report/trash/").status_code == 200


def test_service_mark_done():
    from purchaseorders import report_requests as rr
    tech, c = _tech(), _client()
    po = _po(followed_by=tech)
    _request(c, po)
    req = PurchaseOrderReportRequest.objects.get(entry=po)
    rep = _report(po)
    rr.mark_done(req, rep)
    req.refresh_from_db()
    assert req.status == "done" and req.report == rep and req.done_at
    assert not Notification.objects.filter(recipient=tech, notification_type="po_report_request").exists()
    n = Notification.objects.get(recipient=c.user, notification_type="po_report_signed")
    assert n.link == f"/purchase-orders?apri={po.id}"
