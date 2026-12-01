"""Comando import_inventory: match di Customer/Sito, stati, Location/Telefono,
monitor, deduplica, transazione unica e dry-run senza scritture."""
from io import StringIO

import openpyxl
import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from django.utils import timezone

from core.crypto import decrypt
from core.models import InventoryStatus, InventoryType, SiteStatus
from crm.models import Customer, Site
from inventory.models import Inventory, Monitor

pytestmark = pytest.mark.django_db

HEADERS = [
    "Tipo", "Customer", "Sito", "Nome", "Location", "Telefono", "Hostname",
    "Knumber", "IP Locale", "IP SRSA", "Stato", "Seriale", "Modello",
    "Produttore", "Nota", "VNC Password", "Utente OS", "Password OS",
]


def _row(**kw):
    base = {
        "Tipo": "workstation", "Customer": "AUSLBO", "Sito": "Ospedale di Vergato",
        "Nome": "Refertazione", "Hostname": "aub05wrk202", "Knumber": 103000078,
        "IP Locale": "10.241.33.199", "Stato": "in_use", "Seriale": "4XBTD93",
        "Modello": 3440, "Produttore": "DELL", "VNC Password": "manager",
    }
    base.update(kw)
    return base


def _xlsx(tmp_path, sheets):
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    for name, (headers, rows) in sheets.items():
        ws = wb.create_sheet(name)
        ws.append(headers)
        for r in rows:
            ws.append([r.get(h) for h in headers])
    path = tmp_path / "inv.xlsx"
    wb.save(path)
    return str(path)


def _run(path, *args):
    out = StringIO()
    call_command("import_inventory", path, *args, stdout=out)
    return out.getvalue()


@pytest.fixture
def lookups():
    site_status, _ = SiteStatus.objects.get_or_create(
        key="active_imp", defaults={"label": "Active", "is_active": True, "sort_order": 1}
    )
    for key in ("in_use", "retired"):
        InventoryStatus.objects.get_or_create(
            key=key, defaults={"label": key, "is_active": True, "sort_order": 1}
        )
    InventoryType.objects.get_or_create(
        key="workstation", defaults={"label": "Workstation", "is_active": True, "sort_order": 1}
    )
    customer = Customer.objects.create(name="AUSL Bologna", code="AUSLBO")
    site = Site.objects.create(
        customer=customer, name="Vergato", display_name="Ospedale di Vergato", status=site_status
    )
    other = Site.objects.create(customer=customer, name="Ospedale Bellaria", status=site_status)
    return {"customer": customer, "site": site, "other": other, "site_status": site_status}


def test_imports_row_with_all_fields(tmp_path, lookups):
    path = _xlsx(tmp_path, {"Leo": (HEADERS, [_row(Location="Senologia", Telefono=36021)])})
    out = _run(path, "--sheet", "Leo")

    inv = Inventory.objects.get()
    assert inv.customer == lookups["customer"]
    assert inv.site == lookups["site"]
    assert inv.location == "Senologia"
    assert inv.telefono == "36021"
    assert inv.knumber == "103000078"
    assert inv.model == "3440"
    assert inv.vnc_pwd != "manager" and decrypt(inv.vnc_pwd) == "manager"
    assert "Importati: 1 inventory" in out


def test_customer_and_site_match_ignore_case_and_spaces(tmp_path, lookups):
    rows = [
        _row(Customer="auslbo", Sito="  ospedale   di VERGATO "),
        # niente display_name: si usa name
        _row(Sito="ospedale bellaria", Hostname="h2", Seriale="S2", **{"IP Locale": "10.0.0.2"}),
    ]
    _run(_xlsx(tmp_path, {"S": (HEADERS, rows)}), "--sheet", "S")
    sites = set(Inventory.objects.values_list("site_id", flat=True))
    assert sites == {lookups["site"].pk, lookups["other"].pk}


def test_deleted_customer_and_site_are_ignored(tmp_path, lookups):
    lookups["customer"].deleted_at = timezone.now()
    lookups["customer"].save()
    Customer.objects.create(name="Nuova AUSL", code="AUSLBO")
    out = _run(_xlsx(tmp_path, {"S": (HEADERS, [_row()])}), "--sheet", "S")
    assert "non trovato per 'AUSLBO'" in out  # il sito è del cliente cancellato
    assert Inventory.objects.count() == 0


def test_any_error_rolls_back_everything(tmp_path, lookups):
    rows = [
        _row(),
        _row(Hostname="h2", Seriale="S2", Stato="not_in_use", **{"IP Locale": "10.0.0.2"}),
    ]
    out = _run(_xlsx(tmp_path, {"S": (HEADERS, rows)}), "--sheet", "S")
    assert "Stato 'not_in_use' non esiste" in out
    assert "ANNULLATO" in out
    assert Inventory.objects.count() == 0


def test_skip_errors_imports_valid_rows(tmp_path, lookups):
    rows = [_row(), _row(Hostname="h2", Seriale="S2", Tipo="tostapane")]
    out = _run(_xlsx(tmp_path, {"S": (HEADERS, rows)}), "--sheet", "S", "--skip-errors")
    assert "Tipo 'tostapane' non esiste" in out
    assert Inventory.objects.count() == 1
    assert not InventoryType.objects.filter(key="tostapane").exists()


def test_dry_run_writes_nothing(tmp_path, lookups):
    path = _xlsx(tmp_path, {"S": (HEADERS, [_row(Tipo="nuovo_tipo"), _row(Hostname="x", Seriale="y")])})
    out = _run(path, "--sheet", "S", "--dry-run", "--skip-errors")
    assert "[DRY-RUN] Verrebbero importati: 1 inventory" in out
    assert Inventory.objects.count() == 0
    assert not InventoryType.objects.filter(key="nuovo_tipo").exists()


def test_default_status_fills_empty_status(tmp_path, lookups):
    path = _xlsx(tmp_path, {"S": (HEADERS, [_row(Stato=None)])})
    out = _run(path, "--sheet", "S")
    assert "Stato mancante" in out
    assert Inventory.objects.count() == 0

    _run(path, "--sheet", "S", "--default-status", "retired")
    assert Inventory.objects.get().status.key == "retired"


def test_unknown_default_status_is_rejected(tmp_path, lookups):
    with pytest.raises(CommandError):
        _run(_xlsx(tmp_path, {"S": (HEADERS, [_row()])}), "--sheet", "S", "--default-status", "boh")


def test_duplicates_skipped_in_db_and_across_sheets(tmp_path, lookups):
    rows = [_row()]
    path = _xlsx(tmp_path, {
        "A": (HEADERS, rows),
        "B": (HEADERS, [_row(Hostname="AUB05WRK202", Seriale="altro", **{"IP Locale": "1.1.1.1"})]),
    })
    out = _run(path, "--sheet", "A", "--sheet", "B")
    assert Inventory.objects.count() == 1
    assert "match su: hostname" in out

    out = _run(path, "--sheet", "A")
    assert Inventory.objects.count() == 1
    assert "Importati: 0 inventory" in out


def test_monitor_columns_create_linked_monitors(tmp_path, lookups):
    headers = HEADERS + ["Monitor Amministrativo", "Monitor Refertazione"]
    rows = [_row(**{"Monitor Amministrativo": "A1", "Monitor Refertazione": "35305012; 35305013"})]
    _run(_xlsx(tmp_path, {"Leo": (headers, rows)}), "--sheet", "Leo")

    inv = Inventory.objects.get()
    monitors = {(m.seriale, m.tipo, m.stato) for m in Monitor.objects.filter(inventory=inv)}
    assert monitors == {
        ("A1", "amministrativo", "in_uso"),
        ("35305012", "diagnostico", "in_uso"),
        ("35305013", "diagnostico", "in_uso"),
    }


def test_missing_sheet_or_required_column(tmp_path, lookups):
    path = _xlsx(tmp_path, {"S": (["Tipo", "Sito"], [])})
    with pytest.raises(CommandError, match="Fogli non trovati"):
        _run(path, "--sheet", "Nope")
    with pytest.raises(CommandError, match="colonne obbligatorie"):
        _run(path, "--sheet", "S")
