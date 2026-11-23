import datetime
import io
import uuid

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from PIL import Image

from core.models import InventoryStatus, InventoryType, SiteStatus
from crm.models import Customer, Site
from inventory.models import Inventory
from maintenance.models import IntervalUnit, MaintenanceEvent, MaintenancePlan, MaintenanceReport, ScheduleType
from maintenance.report_pdf import build_report_pdf

pytestmark = pytest.mark.django_db

# La clausola va a capo nel riquadro: si cercano i pezzi, non la frase intera.
CLAUSE_PARTS = (b"Non ricevendo il Vs. buono", b"entro 15 gg", b"procederemo comunque", b"fatturazione")


def _png(name):
    buf = io.BytesIO()
    Image.new("RGBA", (40, 16), (0, 0, 0, 0)).save(buf, format="PNG")
    return SimpleUploadedFile(name, buf.getvalue(), content_type="image/png")


@pytest.fixture
def event():
    cust = Customer.objects.create(name="Cliente SpA")
    plan = MaintenancePlan.objects.create(
        title="P", customer=cust, schedule_type=ScheduleType.INTERVAL,
        interval_unit=IntervalUnit.MONTHS, interval_value=6, next_due_date=timezone.localdate(),
    )
    site = Site.objects.create(customer=cust, name="S", status=SiteStatus.objects.create(key="ss_pdf", label="A"))
    inv = Inventory.objects.create(
        customer=cust, site=site, name="SRV",
        status=InventoryStatus.objects.create(key="st_pdf", label="In use"),
        type=InventoryType.objects.create(key="ty_pdf", label="Server"),
    )
    return MaintenanceEvent.objects.create(plan=plan, inventory=inv, performed_at=datetime.date(2026, 11, 23), result="ok")


def _report(event, **kw):
    data = dict(
        event=event, company="biotron", number=31170, client_uuid=uuid.uuid4(),
        intervention_type="contract", request_text="Verifica periodica", request_date=datetime.date(2026, 11, 20),
        work_done="Controllo generale\nSostituito filtro", instruments=[{"type": "Multimetro", "model": "F87", "serial": "SN123"}],
        spare_parts=["Filtro aria"], place="on_site", start_time=datetime.time(9, 30), end_time=datetime.time(11, 0),
        hours_text="1h 30m", km=42, customer_name="Ospedale Maggiore", customer_address="Via Roma 1, Bologna",
        device_text="Ecografo XY S/N 999", tech_name="Mario Rossi", customer_signer_name="Luigi Bianchi",
        tech_signature=_png("t.png"), customer_signature=_png("c.png"), signed_at=timezone.now(),
    )
    data.update(kw)
    return MaintenanceReport.objects.create(**data)


def _pages(data: bytes) -> int:
    return data.count(b"/Type /Page\n")


def test_biotron_pdf_contains_header_number_and_fields(event):
    data = build_report_pdf(_report(event), compress=False)
    assert data.startswith(b"%PDF")
    for s in (b"BIOTRON", b"31170", b"LAVORO ESEGUITO", b"STRUMENTI UTILIZZATI", *CLAUSE_PARTS,
              b"Luigi Bianchi", b"INIZIO LAVORO", b"Multimetro", b"SN123", b"Filtro aria", b"23/11/2026", b"09:30"):
        assert s in data, s
    assert _pages(data) == 1


def test_medical_imaging_has_hours_not_instruments(event):
    data = build_report_pdf(_report(event, company="medical_imaging", number=9310), compress=False)
    assert b"Medical Imaging srl" in data
    assert b"ORE DI LAVORO" in data
    assert b"1h 30m" in data
    assert b"9310" in data
    assert b"STRUMENTI UTILIZZATI" not in data


def test_long_content_adds_continuation_page(event):
    work = "\n".join(f"Riga di lavoro {i}" for i in range(1, 81))
    parts = [f"Ricambio {i}" for i in range(1, 31)]
    data = build_report_pdf(_report(event, work_done=work, spare_parts=parts), compress=False)
    pages = _pages(data)
    assert pages >= 2
    assert data.count(b"Continuazione") == pages - 1
    assert data.count(b"31170") >= pages
    for i in range(1, 81):
        assert f"(Riga di lavoro {i})".encode() in data, i
    for i in range(1, 31):
        assert f"(Ricambio {i})".encode() in data, i


def test_moderate_overflow_fits_one_continuation_page(event):
    work = "\n".join(f"Riga di lavoro {i}" for i in range(1, 21))
    data = build_report_pdf(_report(event, work_done=work), compress=False)
    assert _pages(data) == 2
    assert b"Continuazione" in data
    assert b"(Riga di lavoro 20)" in data


def test_missing_snapshot_fields_render_blank(event):
    report = _report(
        event, customer_address="", device_text="", request_text="", request_date=None, work_done="",
        instruments=[], spare_parts=[], start_time=None, end_time=None, hours_text="", km=None,
        place="other", place_other="",
    )
    data = build_report_pdf(report, compress=False)
    assert data.startswith(b"%PDF")
    assert _pages(data) == 1


def test_compressed_output_is_valid_pdf(event):
    data = build_report_pdf(_report(event, company="medical_imaging", number=1))
    assert data.startswith(b"%PDF") and data.rstrip().endswith(b"%%EOF")
