"""API del tecnico: rapportino firmato su un PO (spec 2026-11-24)."""
import datetime
import uuid

import pytest
from django.utils import timezone
from django.contrib.auth.models import Permission
from rest_framework.test import APIClient

from core.app_settings import set_settings
from core.models import ModuleSwitch
from core.testing import make_archie_user
from crm.models import Customer
from device.models import Device, DeviceManufacturer, DeviceStatus, DeviceType
from inventory.models import Inventory, InventoryStatus, InventoryType
from maintenance.models import MaintenanceReport
from maintenance.tests.test_signed_report import SIG
from notifications.models import Notification
from purchaseorders import report_requests as svc
from purchaseorders.models import PurchaseOrderEntry, PurchaseOrderReportRequest

pytestmark = pytest.mark.django_db
BASE = "/api/po-report-requests/"
DETAIL_KEYS = {"id", "po_number", "customer_name", "customer_address", "description", "requested_at",
               "requested_by_name", "kind", "assets"}


@pytest.fixture(autouse=True)
def media(settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)


def _u(name="tec"):
    return make_archie_user(username=f"{name}_{uuid.uuid4().hex[:6]}", password="pw", first_name="Mario", last_name="Rossi")


def _c(user):
    c = APIClient()
    c.force_authenticate(user=user)
    return c


def _po(tech, requester=None, customer=None, **kw):
    entry = PurchaseOrderEntry.objects.create(
        offer_date=datetime.date(2026, 11, 1), description="Riparazione", client_name="Biotron",
        purchase_order="PO-9", followed_by=tech, customer=customer, **kw,
    )
    req = svc.open_request(entry, requester or _u("ufficio"))
    return entry, req


def _payload(**kw):
    d = {
        "client_uuid": str(uuid.uuid4()), "company": "biotron", "intervention_type": "contract",
        "request_text": "Guasto", "work_done": "Sostituito", "place": "on_site", "customer_signer_name": "Luigi",
        "tech_signature": SIG, "customer_signature": SIG, "device_text": "TC Siemens",
    }
    d.update(kw)
    return d


def _sign(c, req, **kw):
    return c.post(f"{BASE}{req.id}/signed-report/", _payload(**kw), format="json")


def test_detail_exact_keys_and_no_perms():
    tech = _u()
    entry, req = _po(tech, customer=Customer.objects.create(name="Ospedale X"))
    r = _c(tech).get(f"{BASE}{req.id}/")
    assert r.status_code == 200
    assert set(r.data) == DETAIL_KEYS
    assert r.data["po_number"] == "PO-9" and r.data["customer_name"] == "Ospedale X"
    assert [x["id"] for x in _c(tech).get(f"{BASE}mine/").data] == [req.id]


def test_assets_inventories_and_followed_devices():
    set_settings({"general.vendors": "Biotron"})
    cust = Customer.objects.create(name="Ospedale A")
    itype = InventoryType.objects.get_or_create(key="t5srv", defaults={"label": "Server"})[0]
    st = InventoryStatus.objects.get_or_create(key="in_use", defaults={"label": "In use"})[0]
    Inventory.objects.create(customer=cust, name="SRV-1", status=st, type=itype, hostname="srv1", serial_number="S1")
    gone = Inventory.objects.create(customer=cust, name="SRV-GONE", status=st, type=itype)
    gone.deleted_at = datetime.datetime.now(datetime.timezone.utc)
    gone.save()
    from crm.models import Site, SiteStatus
    site = Site.objects.create(customer=cust, name="S", status=SiteStatus.objects.get_or_create(key="t5", defaults={"label": "A"})[0])
    mk = dict(customer=cust, site=site, type=DeviceType.objects.create(name="Eco"), manufacturer=DeviceManufacturer.objects.create(name="Esaote"),
              status=DeviceStatus.objects.create(name="ok"), model="MyLab")
    Device.objects.create(vendor="Biotron", serial_number="D1", **mk)
    Device.objects.create(vendor="Altro", serial_number="D2", **mk)
    tech = _u()
    _, req = _po(tech, customer=cust)
    labels = [a["label"] for a in _c(tech).get(f"{BASE}{req.id}/").data["assets"]]
    assert len(labels) == 2 and any("srv1" in x for x in labels) and any("D1" in x for x in labels)
    assert not any("D2" in x or "GONE" in x for x in labels)
    _, req2 = _po(_u(), customer=None, customer_placeholder="Nuovo cliente")
    assert _c(req2.assigned_to).get(f"{BASE}{req2.id}/").data["assets"] == []


def test_other_cancelled_done_are_404():
    tech, other = _u(), _u()
    entry, req = _po(tech)
    assert _c(other).get(f"{BASE}{req.id}/").status_code == 404
    assert _c(other).post(f"{BASE}{req.id}/signed-report/", _payload(), format="json").status_code == 404
    svc.cancel_request(req, None)
    assert _c(tech).get(f"{BASE}{req.id}/").status_code == 404
    assert _sign(_c(tech), req).status_code == 404
    entry2, req2 = _po(tech)
    assert _sign(_c(tech), req2).status_code == 201
    assert _c(tech).get(f"{BASE}{req2.id}/").status_code == 404


def test_reassign_old_assignee_gets_404():
    old, new = _u(), _u()
    entry, req = _po(old)
    entry.followed_by = new
    entry.save()
    svc.reassign_open_request(entry)
    assert _c(old).get(f"{BASE}{req.id}/").status_code == 404
    assert _sign(_c(old), req).status_code == 404
    assert _c(new).get(f"{BASE}{req.id}/").status_code == 200


def test_sign_creates_report_numbers_notification():
    set_settings({"maintenance.report_next_biotron": 500})
    tech, office = _u(), _u("ufficio")
    entry, req = _po(tech, requester=office)
    c = _c(tech)
    r = _sign(c, req)
    assert r.status_code == 201, r.data
    assert set(r.data) == {"id", "company", "company_label", "number", "pdf_url"}
    assert r.data["number"] == 500 and r.data["pdf_url"].endswith(f"/api/po-report-requests/{req.id}/pdf/")
    rep = MaintenanceReport.objects.get(pk=r.data["id"])
    assert rep.purchase_order == entry and rep.event is None and rep.tech_name == "Mario Rossi"
    assert rep.customer_name == ""  # né anagrafica né segnaposto: mai il committente
    assert rep.performed_at == timezone.localdate()
    assert rep.pdf_file
    req.refresh_from_db()
    assert req.status == "done" and req.report == rep
    assert Notification.objects.filter(recipient=office, notification_type="po_report_signed").exists()
    assert not Notification.objects.filter(recipient=tech, notification_type="po_report_request").exists()
    pdf = c.get(r.data["pdf_url"])
    assert pdf.status_code == 200 and "X-Accel-Redirect" in pdf
    assert _c(_u()).get(r.data["pdf_url"]).status_code == 404


def test_number_shared_with_maintenance_reports():
    set_settings({"maintenance.report_next_biotron": 700})
    from maintenance.reports import allocate_number
    a = allocate_number("biotron")
    tech = _u()
    _, req = _po(tech)
    n1 = _sign(_c(tech), req).data["number"]
    b = allocate_number("biotron")
    assert (a, n1, b) == (700, 701, 702)


def test_placeholder_customer_in_report():
    tech = _u()
    _, req = _po(tech, customer_placeholder="Clinica Nuova")
    r = _sign(_c(tech), req)
    assert MaintenanceReport.objects.get(pk=r.data["id"]).customer_name == "Clinica Nuova"


def test_idempotency_and_conflicts():
    tech = _u()
    entry, req = _po(tech)
    c = _c(tech)
    u = str(uuid.uuid4())
    r1 = _sign(c, req, client_uuid=u)
    r2 = _sign(c, req, client_uuid=u)
    assert (r1.status_code, r2.status_code) == (201, 200) and r1.data["id"] == r2.data["id"]
    assert MaintenanceReport.objects.filter(purchase_order=entry).count() == 1
    assert _sign(c, req).status_code == 409  # altro uuid, già fatta
    # uuid di un rapportino di manutenzione / di un'altra richiesta
    _, req_b = _po(tech)
    assert _sign(c, req_b, client_uuid=u).status_code == 409
    other = _u()
    _, req_c = _po(other)
    assert _sign(_c(other), req_c, client_uuid=u).status_code == 409


def test_device_text_required_and_validation():
    tech = _u()
    _, req = _po(tech)
    assert _sign(_c(tech), req, device_text="").status_code == 400
    assert _sign(_c(tech), req, device_text="x" * 256).status_code == 400


def test_module_off_404_for_non_superuser():
    tech = _u()
    _, req = _po(tech)
    ModuleSwitch.objects.update_or_create(key="purchase_orders", defaults={"enabled": False})
    from django.core.cache import cache
    from core.modules import invalidate_cache
    invalidate_cache()
    assert _c(tech).get(f"{BASE}{req.id}/").status_code == 404
    su = make_archie_user(username="su5", password="pw")
    su.is_superuser = True
    su.save()
    c = APIClient()
    c.force_login(su)
    assert c.get(f"{BASE}{req.id}/").status_code == 200


from maintenance.tests.test_signed_report import (  # noqa: E402
    URL as MURL, _client as _mclient, _payload as _mpayload, _user as _muser, w,  # noqa: F401
)


def test_maintenance_endpoint_with_po_report_uuid_is_409(w):
    tech = _u()
    _, req = _po(tech)
    r = _sign(_c(tech), req)
    u = str(MaintenanceReport.objects.get(pk=r.data["id"]).client_uuid)
    resp = _mclient(_muser()).post(MURL, _mpayload(w, client_uuid=u), format="json")
    assert resp.status_code == 409


def test_po_endpoint_with_maintenance_report_uuid_is_409(w):
    mu = _muser()
    ok = _mclient(mu).post(MURL, _mpayload(w), format="json")
    assert ok.status_code == 201, ok.data
    u = str(MaintenanceReport.objects.get(event__isnull=False).client_uuid)
    tech = _u()
    _, req = _po(tech)
    assert _sign(_c(tech), req, client_uuid=u).status_code == 409


def test_trashed_report_not_served_nor_retried():
    tech = _u()
    _, req = _po(tech)
    u = str(uuid.uuid4())
    r = _sign(_c(tech), req, client_uuid=u)
    assert r.status_code == 201
    assert _c(tech).get(f"{BASE}{req.id}/pdf/").status_code == 200
    MaintenanceReport.objects.filter(pk=r.data["id"]).update(deleted_at=timezone.now())
    assert _c(tech).get(f"{BASE}{req.id}/pdf/").status_code == 404
    assert _sign(_c(tech), req, client_uuid=u).status_code == 409
