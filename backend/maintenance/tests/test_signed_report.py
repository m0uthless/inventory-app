"""Rapportino firmato dal telefono: POST /api/maintenance-events/signed-report/ (spec 2026-11-23)."""
from __future__ import annotations

import base64
import io
import uuid
from datetime import timedelta
from pathlib import Path
from unittest import mock

import pytest
from django.contrib.auth.models import Permission
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from attendance.models import LeaveArea
from audit.models import AuditEvent
from core.app_settings import set_settings
from core.models import InventoryStatus, InventoryType, SiteStatus, UserProfile
from core.testing import make_archie_user
from crm.models import Customer, Site
from device.models import Device, DeviceManufacturer, DeviceStatus, DeviceType
from inventory.models import Inventory
from maintenance.models import signed_events_q
from maintenance.models import (
    IntervalUnit, MaintenanceEvent, MaintenancePlan, MaintenancePlanDevice, MaintenanceReport, ReportCounter,
    ScheduleType, Tech,
)
from maintenance.reports import last_number

pytestmark = pytest.mark.django_db
URL = "/api/maintenance-events/signed-report/"


def _uid():
    return uuid.uuid4().hex[:6]


def _png_data_url(size=(60, 20), noise=False) -> str:
    buf = io.BytesIO()
    if noise:
        import os
        img = Image.frombytes("RGB", size, os.urandom(size[0] * size[1] * 3))
    else:
        img = Image.new("RGBA", size, (0, 0, 0, 0))
    img.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


SIG = _png_data_url()


@pytest.fixture(autouse=True)
def media(settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    return tmp_path


@pytest.fixture
def w():
    set_settings({"general.vendors": "Biotron", "maintenance.report_next_biotron": 31170})
    ss = SiteStatus.objects.get_or_create(key=f"sr_{_uid()}", defaults={"label": "Active"})[0]
    cust = Customer.objects.create(name=f"Ospedale {_uid()}")
    site = Site.objects.create(customer=cust, name="Pad. 5", status=ss, address_line1="Via Albertoni 15", city="Bologna")
    today = timezone.localdate()
    itype = InventoryType.objects.get_or_create(key=f"sr_srv_{_uid()}", defaults={"label": "Server"})[0]
    ist = InventoryStatus.objects.get_or_create(key="in_use", defaults={"label": "In use"})[0]
    iplan = MaintenancePlan.objects.create(
        title="PM Server", customer=cust, schedule_type=ScheduleType.INTERVAL,
        interval_unit=IntervalUnit.MONTHS, interval_value=6, next_due_date=today - timedelta(days=3),
    )
    iplan.inventory_types.set([itype])
    inv = Inventory.objects.create(customer=cust, site=site, name="SRV-1", status=ist, type=itype,
                                   hostname="srv-pacs01", knumber="K1234", serial_number=f"SN-I-{_uid()}")
    dev = Device.objects.create(
        customer=cust, site=site, type=DeviceType.objects.create(name=f"Ecografo{_uid()}"),
        manufacturer=DeviceManufacturer.objects.create(name=f"Esaote{_uid()}"), model="MyLab",
        status=DeviceStatus.objects.create(name=f"S_{_uid()}"), serial_number=f"SN-D-{_uid()}", vendor="Biotron",
    )
    dplan = MaintenancePlan.objects.create(
        title="PM Eco", customer=cust, target="device", schedule_type=ScheduleType.INTERVAL,
        interval_unit=IntervalUnit.YEARS, interval_value=1, next_due_date=today - timedelta(days=3),
    )
    MaintenancePlanDevice.objects.create(plan=dplan, device=dev)
    tech = Tech.objects.create(first_name="Mario", last_name="Rossi", email="t@example.com")
    return {"cust": cust, "site": site, "inv": inv, "iplan": iplan, "dev": dev, "dplan": dplan, "tech": tech, "today": today}


def _client(user):
    c = APIClient()
    c.force_authenticate(user=user)
    return c


def _user(*perms, area=None):
    u = make_archie_user(username=f"sr_{_uid()}", password="pw")
    u.user_permissions.add(*Permission.objects.filter(content_type__app_label="maintenance", codename__in=perms or ["add_maintenanceevent"]))
    if area is not None:
        p, _ = UserProfile.objects.get_or_create(user=u)
        p.leave_area = area
        p.save(update_fields=["leave_area"])
    return type(u).objects.get(pk=u.pk)


def _payload(w, **kw):
    data = {
        "client_uuid": str(uuid.uuid4()),
        "plan": w["iplan"].id, "inventory": w["inv"].id,
        "performed_at": w["today"].isoformat(), "result": "ok", "tech": w["tech"].id,
        "company": "biotron", "intervention_type": "contract",
        "request_text": "Manutenzione programmata — PM Server", "request_date": w["today"].isoformat(),
        "work_done": "Controllo generale\nPulizia filtri",
        "instruments": [{"type": "Multimetro", "model": "F87", "serial": "123"}],
        "spare_parts": ["Filtro aria"],
        "place": "on_site", "place_other": "", "start_time": "09:30", "end_time": "11:00",
        "hours_text": "1 h 30", "km": 42, "customer_signer_name": "Luigi Bianchi",
        "tech_signature": SIG, "customer_signature": SIG,
    }
    data.update(kw)
    return data


def _media_files(media: Path, folder: str):
    d = media / folder
    return [p for p in d.rglob("*") if p.is_file()] if d.exists() else []


def test_creates_event_report_pdf_and_advances_due(w):
    c = _client(_user())
    r = c.post(URL, _payload(w), format="json")
    assert r.status_code == 201, r.data
    ev = MaintenanceEvent.objects.get(pk=r.data["id"])
    assert ev.notes == "Controllo generale\nPulizia filtri"
    assert ev.result == "ok" and ev.tech_id == w["tech"].id
    with ev.pdf_file.open("rb") as fh:
        assert fh.read(5) == b"%PDF-"
    assert ev.pdf_file.name.endswith("rapportino_biotron_31170.pdf")
    rep = ev.report
    assert rep.number == 31170 and rep.company == "biotron"
    assert r.data["report"]["number"] == 31170
    assert r.data["report"]["company"] == "biotron"
    assert r.data["report"]["company_label"] == "Biotron S.p.A."
    assert r.data["report"]["customer_signer_name"] == "Luigi Bianchi"
    assert r.data["pdf_url"]
    w["iplan"].refresh_from_db()
    assert w["iplan"].next_due_date > w["today"]
    audit = AuditEvent.objects.filter(object_id=str(ev.id), action="create").latest("created_at")
    dump = repr(audit.changes) + repr(audit.metadata) + audit.subject
    assert "31170" in dump and "biotron" in dump
    assert "base64" not in dump and "iVBOR" not in dump


def test_report_field_null_for_plain_events(w):
    ev = MaintenanceEvent.objects.create(plan=w["iplan"], inventory=w["inv"], performed_at=w["today"], result="ok", tech=w["tech"])
    u = _user("view_maintenanceevent")
    r = _client(u).get(f"/api/maintenance-events/{ev.id}/")
    assert r.status_code == 200
    assert r.data["report"] is None


def test_snapshot_fields(w):
    c = _client(_user())
    r = c.post(URL, _payload(w), format="json")
    assert r.status_code == 201, r.data
    rep = MaintenanceReport.objects.get(event_id=r.data["id"])
    assert rep.customer_name == w["cust"].name
    assert "Pad. 5" in rep.customer_address
    assert "Via Albertoni 15" in rep.customer_address and "Bologna" in rep.customer_address
    inv = w["inv"]
    assert rep.device_text == f"Server · srv-pacs01 / K1234 · S/N {inv.serial_number}"
    assert rep.tech_name == "Mario Rossi"
    assert rep.customer_signer_name == "Luigi Bianchi"
    assert rep.instruments == [{"type": "Multimetro", "model": "F87", "serial": "123"}]
    assert rep.spare_parts == ["Filtro aria"]

    dev = w["dev"]
    r = c.post(URL, _payload(w, plan=w["dplan"].id, inventory=None, device=dev.id), format="json")
    assert r.status_code == 201, r.data
    rep = MaintenanceReport.objects.get(event_id=r.data["id"])
    assert rep.number == 31171
    assert rep.device_text == f"{dev.type.name} · {dev.manufacturer.name} MyLab · S/N {dev.serial_number}"


def test_same_uuid_is_idempotent(w):
    c = _client(_user())
    payload = _payload(w)
    r1 = c.post(URL, payload, format="json")
    r2 = c.post(URL, payload, format="json")
    assert r1.status_code == 201, r1.data
    assert r2.status_code == 200, r2.data
    assert r1.data["id"] == r2.data["id"]
    assert MaintenanceEvent.objects.filter(plan=w["iplan"]).count() == 1
    assert last_number("biotron") == 31170

    other = _client(_user())
    r3 = other.post(URL, payload, format="json")
    assert r3.status_code == 409
    assert MaintenanceEvent.objects.filter(plan=w["iplan"]).count() == 1


@pytest.mark.parametrize("result", ["ko", "partial"])
def test_note_required_for_ko_and_partial(w, result):
    c = _client(_user())
    r = c.post(URL, _payload(w, result=result, work_done=""), format="json")
    assert r.status_code == 400
    assert "work_done" in r.data
    r = c.post(URL, _payload(w, result=result, work_done="Da sostituire la sonda"), format="json")
    assert r.status_code == 201, r.data


def test_result_not_planned_rejected(w):
    r = _client(_user()).post(URL, _payload(w, result="not_planned"), format="json")
    assert r.status_code == 400 and "result" in r.data


def test_signature_validation(w):
    c = _client(_user())
    gif = "data:image/png;base64," + base64.b64encode(b"GIF89a" + b"\0" * 40).decode()
    big = _png_data_url(size=(400, 400), noise=True)
    assert len(base64.b64decode(big.split(",", 1)[1])) > 300 * 1024
    cases = [
        ("tech_signature", None),
        ("customer_signature", ""),
        ("tech_signature", gif),
        ("customer_signature", "not a data url"),
        ("customer_signature", "data:image/png;base64,@@@"),
        ("tech_signature", big),
    ]
    for field, value in cases:
        payload = _payload(w)
        if value is None:
            payload.pop(field)
        else:
            payload[field] = value
        r = c.post(URL, payload, format="json")
        assert r.status_code == 400, (field, r.data)
        assert field in r.data, (field, r.data)
    r = c.post(URL, _payload(w, customer_signer_name="  "), format="json")
    assert r.status_code == 400 and "customer_signer_name" in r.data
    assert not MaintenanceEvent.objects.filter(plan=w["iplan"]).exists()
    assert last_number("biotron") == 0


def _png_declaring(width: int, height: int) -> str:
    """PNG minimo con IHDR che dichiara width×height e un IDAT minuscolo (i pixel non ci sono)."""
    import struct
    import zlib

    def chunk(kind: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", width, height, 1, 0, 0, 0, 0)
    raw = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(b"\0")) + chunk(b"IEND", b"")
    return "data:image/png;base64," + base64.b64encode(raw).decode()


@pytest.mark.parametrize("size", [(4001, 10), (10, 4001), (100_000, 100_000), (20_000, 20_000)])
def test_signature_dimensions_capped(w, size):
    payload = _payload(w, customer_signature=_png_declaring(*size))
    r = _client(_user()).post(URL, payload, format="json")
    assert r.status_code == 400, r.data
    assert "customer_signature" in r.data
    assert not MaintenanceEvent.objects.filter(plan=w["iplan"]).exists()


def test_signature_at_max_side_accepted(w):
    buf = io.BytesIO()
    Image.new("1", (4000, 4)).save(buf, format="PNG")
    sig = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
    r = _client(_user()).post(URL, _payload(w, tech_signature=sig), format="json")
    assert r.status_code == 201, r.data


def test_text_and_list_limits(w):
    c = _client(_user())
    for kw, field in [
        ({"hours_text": "x" * 65}, "hours_text"),
        ({"customer_signer_name": "x" * 256}, "customer_signer_name"),
        ({"place": "other", "place_other": "x" * 256}, "place_other"),
        ({"place": "other", "place_other": ""}, "place_other"),
        ({"instruments": [{"type": "a", "model": "b", "serial": "c"}] * 31}, "instruments"),
        ({"spare_parts": ["x"] * 61}, "spare_parts"),
        ({"spare_parts": ["x" * 256]}, "spare_parts"),
        ({"request_text": ""}, "request_text"),
        ({"company": "acme"}, "company"),
    ]:
        r = c.post(URL, _payload(w, **kw), format="json")
        assert r.status_code == 400, (field, r.data)
        assert field in r.data, (field, r.data)


def test_area_and_permissions(w):
    # senza add_maintenanceevent → 403
    r = _client(_user("view_maintenanceevent")).post(URL, _payload(w), format="json")
    assert r.status_code == 403
    # piano di un'altra area → 403
    bo = LeaveArea.objects.create(key=f"a_{_uid()}", label="Bologna")
    rn = LeaveArea.objects.create(key=f"a_{_uid()}", label="Romagna")
    MaintenancePlan.objects.filter(pk=w["iplan"].pk).update(area=rn)
    r = _client(_user(area=bo)).post(URL, _payload(w), format="json")
    assert r.status_code == 403
    assert _client(_user(area=rn)).post(URL, _payload(w), format="json").status_code == 201
    # device non seguito → 400
    Device.objects.filter(pk=w["dev"].pk).update(vendor="")
    r = _client(_user()).post(URL, _payload(w, plan=w["dplan"].id, inventory=None, device=w["dev"].id), format="json")
    assert r.status_code == 400 and "device" in r.data
    # utente Portal → 403
    from django.contrib.auth import get_user_model
    from portal.models import PortalUserProfile

    u = get_user_model().objects.create_user(username=f"p_{_uid()}", password="pw")
    prof = PortalUserProfile.objects.create(user=u, customer=w["cust"])
    prof.customers.add(w["cust"])
    u.user_permissions.add(*Permission.objects.filter(codename="add_maintenanceevent"))
    r = _client(u).post(URL, _payload(w), format="json")
    assert r.status_code == 403
    assert MaintenanceReport.objects.count() == 1


def test_inventory_of_another_customer_rejected(w):
    other = Customer.objects.create(name=f"Altro {_uid()}")
    inv = Inventory.objects.create(customer=other, site=None, name="X", status=w["inv"].status, type=w["inv"].type)
    r = _client(_user()).post(URL, _payload(w, inventory=inv.id), format="json")
    assert r.status_code == 400 and "inventory" in r.data


def test_pdf_failure_rolls_back(w, media):
    c = _client(_user())
    due_before = w["iplan"].next_due_date
    with mock.patch("maintenance.api.signed_report.build_report_pdf", side_effect=RuntimeError("boom")):
        r = c.post(URL, _payload(w), format="json")
    assert r.status_code == 500
    assert not MaintenanceEvent.objects.exists()
    assert not MaintenanceReport.objects.exists()
    assert _media_files(media, "maintenance_reports") == []
    assert _media_files(media, "maintenance_events") == []
    assert ReportCounter.objects.filter(company="biotron", last_number__gt=0).count() == 0
    assert last_number("biotron") == 0
    w["iplan"].refresh_from_db()
    assert w["iplan"].next_due_date == due_before


def test_pdf_save_failure_removes_signature_files(w, media):
    c = _client(_user())
    with mock.patch("maintenance.api.signed_report.recalculate_plan_due_date", side_effect=RuntimeError("boom")):
        r = c.post(URL, _payload(w), format="json")
    assert r.status_code == 500
    assert not MaintenanceReport.objects.exists()
    assert _media_files(media, "maintenance_reports") == []
    assert _media_files(media, "maintenance_events") == []


def test_hours_after_midnight(w):
    r = _client(_user()).post(URL, _payload(w, start_time="23:30", end_time="01:15", hours_text="1 h 45"), format="json")
    assert r.status_code == 201, r.data
    rep = MaintenanceReport.objects.get(event_id=r.data["id"])
    assert rep.start_time.hour == 23 and rep.end_time.hour == 1


# ── Rapportino unico per più sistemi (selezione in Scadenze) ──────────────────

def test_one_report_for_many_systems(w):
    inv2 = Inventory.objects.create(customer=w["cust"], site=w["site"], name="SRV-2", status=w["inv"].status, type=w["inv"].type,
                                    hostname="srv-pacs02", serial_number=f"SN-I2-{_uid()}")
    targets = [{"plan": w["iplan"].id, "inventory": inv2.id}, {"plan": w["dplan"].id, "device": w["dev"].id}]
    r = _client(_user()).post(URL, _payload(w, targets=targets), format="json")
    assert r.status_code == 201, r.data
    main = MaintenanceEvent.objects.get(pk=r.data["id"])
    rep = main.report
    extras = list(MaintenanceEvent.objects.filter(signed_with=rep))
    assert {e.inventory_id or e.device_id for e in extras} == {inv2.id, w["dev"].id}
    # Un solo numero, un PDF uguale su ogni intervento, tutti i sistemi nell'apparecchio.
    assert MaintenanceReport.objects.filter(client_uuid=rep.client_uuid).count() == 1
    assert all("rapportino_biotron_31170" in e.pdf_file.name for e in extras)
    assert "srv-pacs01" in rep.device_text and "srv-pacs02" in rep.device_text and "MyLab" in rep.device_text
    assert "Pad. 5" not in rep.device_text  # stesso sito: non si ripete
    # Tutti risultano firmati e bloccati; le scadenze escono dall'elenco.
    c = _client(_user("view_maintenanceevent", "change_maintenanceevent"))
    assert c.get(f"/api/maintenance-events/{extras[0].id}/").data["report"]["number"] == 31170
    assert c.patch(f"/api/maintenance-events/{extras[0].id}/", {"notes": "x"}, format="json").status_code == 409
    assert MaintenanceEvent.objects.filter(signed_events_q()).count() == 3


def test_many_systems_same_customer_and_no_duplicates(w):
    other = Customer.objects.create(name=f"Altro {_uid()}")
    oplan = MaintenancePlan.objects.create(title="Altro", customer=other, schedule_type=ScheduleType.INTERVAL,
                                           interval_unit=IntervalUnit.YEARS, interval_value=1, next_due_date=w["today"])
    oplan.inventory_types.set([w["inv"].type])
    oinv = Inventory.objects.create(customer=other, site=None, name="O", status=w["inv"].status, type=w["inv"].type)
    c = _client(_user())
    r = c.post(URL, _payload(w, targets=[{"plan": oplan.id, "inventory": oinv.id}]), format="json")
    assert r.status_code == 400 and "targets" in r.data
    r = c.post(URL, _payload(w, targets=[{"plan": w["iplan"].id, "inventory": w["inv"].id}]), format="json")
    assert r.status_code == 400 and "targets" in r.data
    assert not MaintenanceEvent.objects.exists()
