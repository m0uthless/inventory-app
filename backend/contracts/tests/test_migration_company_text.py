"""Migrazione `contracts.0005_company_text`: la Società passa da FK verso
`core.CustomerStatus` al nome come testo (spec 2026-11-21)."""
from __future__ import annotations

from datetime import date

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

BEFORE = [("contracts", "0004_contractreminder")]
AFTER = [("contracts", "0005_company_text")]


def _migrate(targets):
    executor = MigrationExecutor(connection)
    executor.loader.build_graph()
    executor.migrate(targets)
    executor.loader.build_graph()
    return executor.loader.project_state(targets).apps


@pytest.mark.django_db(transaction=True)
def test_company_label_copied_as_text():
    apps = _migrate(BEFORE)
    CustomerStatus = apps.get_model("core", "CustomerStatus")
    Customer = apps.get_model("crm", "Customer")
    Contract = apps.get_model("contracts", "Contract")
    philips = CustomerStatus.objects.create(key="mig_philips", label="Philips ")
    customer = Customer.objects.create(name="Cliente migrazione", status=philips)
    common = dict(customer=customer, title="T", start_date=date(2026, 1, 1), end_date=date(2026, 12, 31))
    with_co = Contract.objects.create(code="MIG-1", company=philips, **common)
    without = Contract.objects.create(code="MIG-2", company=None, **common)

    apps = _migrate(AFTER)
    Contract = apps.get_model("contracts", "Contract")
    assert Contract.objects.get(pk=with_co.pk).company == "Philips"
    assert Contract.objects.get(pk=without.pk).company == ""

    leaf = MigrationExecutor(connection).loader.graph.leaf_nodes()
    _migrate(leaf)


@pytest.mark.django_db(transaction=True)
def test_seed_typo_medial_imaging_becomes_medical_imaging():
    """Il vecchio seed_defaults rimetteva l'etichetta «Medial Imaging»: la migrazione la corregge."""
    apps = _migrate(BEFORE)
    CustomerStatus = apps.get_model("core", "CustomerStatus")
    Customer = apps.get_model("crm", "Customer")
    Contract = apps.get_model("contracts", "Contract")
    mi = CustomerStatus.objects.create(key="mig_mi", label="Medial Imaging")
    customer = Customer.objects.create(name="Cliente MI", status=mi)
    c = Contract.objects.create(code="MIG-3", customer=customer, title="T", company=mi,
                                start_date=date(2026, 1, 1), end_date=date(2026, 12, 31))

    apps = _migrate([("contracts", "0006_fix_medial_imaging")])
    assert apps.get_model("contracts", "Contract").objects.get(pk=c.pk).company == "Medical Imaging"

    _migrate(MigrationExecutor(connection).loader.graph.leaf_nodes())
