"""Fix della revisione finale: permesso di lettura, area nei KPI, ripristino del rapportino, notifiche lette."""
import uuid

import pytest
from django.contrib.auth.models import Permission
from rest_framework.test import APIClient

from core.testing import make_archie_user
from notifications.models import Notification
from purchaseorders.models import PurchaseOrderReportRequest
from purchaseorders.tests.test_po_areas import _area, _client as _office_client, _po
from purchaseorders.tests.test_report_requests import _client, _report, _request, _tech, _po as _po_f
from django.utils import timezone

pytestmark = pytest.mark.django_db

URL = "/api/purchase-order-entries/"


def _bare_client(view=False):
    u = make_archie_user(username=f"b_{uuid.uuid4().hex[:6]}", password="pw")
    if view:
        u.user_permissions.add(Permission.objects.get(codename="view_purchaseorderentry", content_type__app_label="purchaseorders"))
    c = APIClient()
    c.force_authenticate(user=type(u).objects.get(pk=u.pk))
    return c


def _paths(po):
    return [
        URL, f"{URL}{po.id}/", f"{URL}summary/", f"{URL}totals/",
        f"{URL}{po.id}/documents/", f"{URL}{po.id}/documents/1/", f"{URL}{po.id}/signed-report/pdf/",
    ]


def test_read_endpoints_require_view_permission():
    po = _po(None)
    c = _bare_client()
    for p in _paths(po):
        assert c.get(p).status_code in (403, 404), p
        assert c.get(p).status_code != 200, p
    for p in _paths(po)[:5]:
        assert c.get(p).status_code == 403, p


def test_read_endpoints_ok_with_view_permission():
    po = _po(None)
    c = _bare_client(view=True)
    for p in _paths(po)[:5]:
        assert c.get(p).status_code == 200, p


def test_technician_api_needs_no_po_permission():
    tech, c = _tech(), _client()
    po = _po_f(followed_by=tech)
    _request(c, po)
    req = PurchaseOrderReportRequest.objects.get(entry=po)
    t = APIClient()
    t.force_authenticate(user=tech)
    assert t.get(f"/api/po-report-requests/{req.id}/").status_code == 200


def test_summary_filters_by_area():
    bo, rn = _area("Bologna"), _area("Romagna")
    _po(bo, amount="10.00"); _po(rn, amount="20.00"); _po(None, amount="40.00")
    c = _office_client(None, with_all=True)
    assert c.get(f"{URL}summary/").json()["total_amount"] == "70.00"
    assert c.get(f"{URL}summary/?area={bo.id}").json()["total_amount"] == "10.00"
    assert c.get(f"{URL}summary/?area=none").json()["total_amount"] == "40.00"


def test_restore_report_cancels_open_request():
    tech, c = _tech(), _client()
    po = _po_f(followed_by=tech)
    _report(po, deleted_at=timezone.now())
    assert _request(c, po).status_code == 201
    r = c.post(f"{URL}{po.id}/signed-report/restore/")
    assert r.status_code == 200, r.data
    req = PurchaseOrderReportRequest.objects.get(entry=po)
    assert req.status == "cancelled"
    assert not Notification.objects.filter(notification_type="po_report_request").exists()


def test_cancel_and_done_drop_read_notifications_too():
    tech, c = _tech(), _client()
    po = _po_f(followed_by=tech)
    _request(c, po)
    Notification.objects.filter(notification_type="po_report_request").update(is_read=True)
    assert c.post(f"{URL}{po.id}/cancel-report-request/").status_code == 200
    assert not Notification.objects.filter(notification_type="po_report_request").exists()

    from purchaseorders import report_requests
    po2 = _po_f(followed_by=tech)
    _request(c, po2)
    Notification.objects.filter(notification_type="po_report_request").update(is_read=True)
    req = PurchaseOrderReportRequest.objects.get(entry=po2)
    report_requests.mark_done(req, _report(po2))
    assert not Notification.objects.filter(notification_type="po_report_request").exists()
