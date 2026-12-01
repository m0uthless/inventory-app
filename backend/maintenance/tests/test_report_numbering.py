import uuid

import pytest
from django.utils import timezone
from django.db import IntegrityError, transaction

from core.app_settings import SettingError, set_settings
from core.models import InventoryStatus, InventoryType, SiteStatus
from crm.models import Customer, Site
from inventory.models import Inventory
from maintenance.models import IntervalUnit, MaintenanceEvent, MaintenancePlan, MaintenanceReport, ScheduleType
from maintenance.reports import allocate_number

pytestmark = pytest.mark.django_db

BIO = "maintenance.report_next_biotron"


def _alloc(company):
    with transaction.atomic():
        return allocate_number(company)


def test_first_number_uses_setting():
    set_settings({BIO: 31168})
    assert _alloc("biotron") == 31168
    assert _alloc("biotron") == 31169


def test_companies_are_independent():
    set_settings({BIO: 100, "maintenance.report_next_medical_imaging": 5})
    assert _alloc("biotron") == 100
    assert _alloc("medical_imaging") == 5
    assert _alloc("biotron") == 101
    assert _alloc("medical_imaging") == 6


def test_setting_lower_than_last_is_rejected():
    set_settings({BIO: 31168})
    _alloc("biotron")
    _alloc("biotron")
    with pytest.raises(SettingError) as exc:
        set_settings({BIO: 31000})
    assert "31169" in str(exc.value)
    set_settings({BIO: 31170})
    assert _alloc("biotron") == 31170


def test_setting_raised_jumps_ahead():
    set_settings({BIO: 31168})
    _alloc("biotron")
    _alloc("biotron")
    set_settings({BIO: 32000})
    assert _alloc("biotron") == 32000


def test_resaving_unchanged_value_is_accepted():
    set_settings({BIO: 31168})
    _alloc("biotron")
    set_settings({BIO: 31168})


def _report(event, number, company="biotron"):
    return MaintenanceReport.objects.create(
        event=event, company=company, number=number, client_uuid=uuid.uuid4(),
        intervention_type="warranty", place="in_house", customer_name="Cliente",
        tech_name="Tecnico", customer_signer_name="Firmatario", tech_signature="a.png",
        customer_signature="b.png", signed_at=timezone.now(),
    )


def test_number_unique_per_company():
    cust = Customer.objects.create(name="Cliente SpA")
    plan = MaintenancePlan.objects.create(
        title="P", customer=cust, schedule_type=ScheduleType.INTERVAL,
        interval_unit=IntervalUnit.MONTHS, interval_value=6, next_due_date=timezone.localdate(),
    )
    itype = InventoryType.objects.create(key="srv_rep", label="Server")
    ist = InventoryStatus.objects.create(key="in_use_rep", label="In use")
    site = Site.objects.create(customer=cust, name="S", status=SiteStatus.objects.create(key="ss_rep", label="A"))
    inv = Inventory.objects.create(customer=cust, site=site, name="SRV", status=ist, type=itype)
    e1 = MaintenanceEvent.objects.create(plan=plan, inventory=inv, performed_at=timezone.localdate(), result="ok")
    e2 = MaintenanceEvent.objects.create(plan=plan, inventory=inv, performed_at=timezone.localdate(), result="ok")
    e3 = MaintenanceEvent.objects.create(plan=plan, inventory=inv, performed_at=timezone.localdate(), result="ok")
    _report(e1, 7)
    _report(e3, 7, company="medical_imaging")  # altra azienda: ok
    with pytest.raises(IntegrityError), transaction.atomic():
        _report(e2, 7)
