"""Il rapportino firmato può stare su un evento di manutenzione oppure su un PO."""
from __future__ import annotations

import datetime
import importlib
import uuid

import pytest
from django.apps import apps as django_apps
from django.db import IntegrityError, transaction
from django.utils import timezone

from core.purge_policy import get_purge_blockers, try_purge_instance
from core.models import InventoryStatus, InventoryType, SiteStatus
from crm.models import Customer, Site
from inventory.models import Inventory
from maintenance.models import IntervalUnit, MaintenanceEvent, MaintenancePlan, MaintenanceReport, ScheduleType
from maintenance.report_pdf import build_report_pdf
from maintenance.tests.test_report_pdf import _png
from purchaseorders.models import PurchaseOrderEntry

pytestmark = pytest.mark.django_db


def _event(day=datetime.date(2026, 11, 23)):
    cust = Customer.objects.create(name="Cliente SpA")
    plan = MaintenancePlan.objects.create(
        title="P", customer=cust, schedule_type=ScheduleType.INTERVAL,
        interval_unit=IntervalUnit.MONTHS, interval_value=6, next_due_date=timezone.localdate(),
    )
    site = Site.objects.create(customer=cust, name="S", status=SiteStatus.objects.get_or_create(key="ss_gen", defaults={"label": "A"})[0])
    inv = Inventory.objects.create(
        customer=cust, site=site, name="SRV",
        status=InventoryStatus.objects.get_or_create(key="st_gen", defaults={"label": "In use"})[0],
        type=InventoryType.objects.get_or_create(key="ty_gen", defaults={"label": "Server"})[0],
    )
    return MaintenanceEvent.objects.create(plan=plan, inventory=inv, performed_at=day, result="ok")


def _po():
    return PurchaseOrderEntry.objects.create(offer_date=datetime.date(2026, 11, 1), description="Riparazione", client_name="Biotron")


_n = iter(range(40000, 50000))


def _report(**kw):
    data = dict(
        company="biotron", number=next(_n), client_uuid=uuid.uuid4(), intervention_type="contract",
        place="on_site", customer_name="Ospedale", tech_name="Mario", customer_signer_name="Luigi",
        tech_signature=_png("t.png"), customer_signature=_png("c.png"), signed_at=timezone.now(),
        performed_at=datetime.date(2026, 11, 24),
    )
    data.update(kw)
    return MaintenanceReport.objects.create(**data)


def test_report_needs_exactly_one_target():
    with pytest.raises(IntegrityError), transaction.atomic():
        _report()
    with pytest.raises(IntegrityError), transaction.atomic():
        _report(event=_event(), purchase_order=_po())


def test_one_active_report_per_po():
    po = _po()
    first = _report(purchase_order=po)
    with pytest.raises(IntegrityError), transaction.atomic():
        _report(purchase_order=po)
    first.deleted_at = timezone.now()
    first.save()
    _report(purchase_order=po)
    assert po.signed_reports.count() == 2


def test_backfill_performed_at():
    ev = _event(datetime.date(2026, 5, 4))
    rep = _report(event=ev)
    mod = importlib.import_module("maintenance.migrations.0015_report_general")
    # Dato come prima della migrazione: performed_at non ancora valorizzato.
    MaintenanceReport.objects.filter(pk=rep.pk).update(performed_at=datetime.date(2000, 1, 1))
    mod._backfill(django_apps, None)
    rep.refresh_from_db()
    assert rep.performed_at == datetime.date(2026, 5, 4)


def test_pdf_uses_report_performed_at():
    po = _po()
    rep = _report(purchase_order=po, performed_at=datetime.date(2026, 3, 9))
    assert rep.pdf_field is rep.pdf_file or rep.pdf_field == rep.pdf_file
    pdf = build_report_pdf(rep, compress=False)
    assert b"09/03/2026" in pdf


def test_event_report_pdf_field_is_event_file():
    ev = _event()
    rep = _report(event=ev)
    assert rep.performed_at == datetime.date(2026, 11, 24)
    assert rep.pdf_field == ev.pdf_file


def test_po_with_signed_report_not_purged():
    po = _po()
    rep = _report(purchase_order=po)
    assert {"label": "rapportini firmati", "count": 1} in get_purge_blockers(po)
    rep.deleted_at = timezone.now()
    rep.save()
    po.deleted_at = timezone.now()
    po.save()
    assert {"label": "rapportini firmati", "count": 1} in get_purge_blockers(po)
    ok, reason, _ = try_purge_instance(po)
    assert not ok and reason
    assert PurchaseOrderEntry.objects.filter(pk=po.pk).exists()
