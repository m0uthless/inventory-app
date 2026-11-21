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
