"""
Import massivo di record Inventory (HCIS) da un file Excel.

Mappatura colonne Excel -> campi Inventory:
  Tipo         -> type      (core.InventoryType attivo, per "key"; NON viene creato)
  Customer     -> customer  (crm.Customer attivo, per "code", maiuscole ignorate)
  Sito         -> site      (crm.Site attivo del customer, per "display_name",
                             altrimenti per "name"; maiuscole e spazi doppi ignorati)
  Nome         -> name      (obbligatorio)
  Location     -> location
  Telefono     -> telefono
  Hostname     -> hostname
  Knumber      -> knumber
  IP Locale    -> local_ip
  IP SRSA      -> srsa_ip
  Stato        -> status    (core.InventoryStatus attivo, per "key";
                             vuoto -> --default-status se indicato)
  Seriale      -> serial_number
  Modello      -> model
  Produttore   -> manufacturer
  Nota         -> notes
  VNC Password -> vnc_pwd   (cifrata al salvataggio)
  Utente OS    -> os_user
  Password OS  -> os_pwd    (cifrata al salvataggio)

Colonne opzionali dei monitor (ogni valore = seriale di un monitor collegato,
stato "In uso"; più seriali nella stessa cella separati da virgola o ";"):
  Monitor Amministrativo -> Monitor tipo "amministrativo"
  Monitor Refertazione   -> Monitor tipo "diagnostico"
  Monitor Diagnostico    -> Monitor tipo "diagnostico"

Deduplica: se esiste già un Inventory attivo (anche importato poco prima nello
stesso run) con lo stesso hostname (maiuscole ignorate), serial_number o
local_ip, la riga viene saltata e segnalata. Un monitor con un seriale già
presente non viene ricreato.

Tutto il run è una transazione unica: se c'è anche un solo errore non viene
scritto nulla (salvo --skip-errors, che importa le righe valide). --dry-run
esegue tutto e poi annulla, così il report è identico a quello reale.

Uso:
  python manage.py import_inventory /tmp/inventory.xlsx --sheet Leo --dry-run
  python manage.py import_inventory /tmp/inventory.xlsx --sheet Leo --sheet Nic
  python manage.py import_inventory /tmp/inventory.xlsx --sheet Fabio --default-status in_use
"""

import re

import openpyxl
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import Q

from core.models import InventoryStatus, InventoryType
from crm.models import Customer, Site
from inventory.models import Inventory, Monitor

COLUMN_MAP = {
    "Nome": "name",
    "Location": "location",
    "Telefono": "telefono",
    "Hostname": "hostname",
    "Knumber": "knumber",
    "IP Locale": "local_ip",
    "IP SRSA": "srsa_ip",
    "Seriale": "serial_number",
    "Modello": "model",
    "Produttore": "manufacturer",
    "Nota": "notes",
    "VNC Password": "vnc_pwd",
    "Utente OS": "os_user",
    "Password OS": "os_pwd",
}

MONITOR_COLUMNS = {
    "Monitor Amministrativo": Monitor.Tipo.AMMINISTRATIVO,
    "Monitor Refertazione": Monitor.Tipo.DIAGNOSTICO,
    "Monitor Diagnostico": Monitor.Tipo.DIAGNOSTICO,
}

LOOKUP_COLUMNS = ("Tipo", "Customer", "Sito", "Stato")
REQUIRED_COLUMNS = ("Tipo", "Customer", "Nome")
KNOWN_COLUMNS = set(COLUMN_MAP) | set(MONITOR_COLUMNS) | set(LOOKUP_COLUMNS)

# Campi cifrati: la max_length vale per il testo cifrato, non per il chiaro.
ENCRYPTED_FIELDS = {"os_pwd", "vnc_pwd", "app_pwd"}


class _Rollback(Exception):
    """Usata per annullare la transazione (dry-run o errori)."""


def _clean(value):
    """Testo pulito o None. I numeri interi letti da Excel come float
    (es. 103000078.0) tornano interi."""
    if value is None:
        return None
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    text = str(value).strip()
    return text or None


def _norm(value):
    """Forma di confronto: minuscolo, spazi multipli ridotti a uno."""
    return re.sub(r"\s+", " ", value).strip().lower()


def _norm_key(value):
    return _norm(value).replace(" ", "_")


class Command(BaseCommand):
    help = "Importa inventory (HCIS) da un file Excel in inventory.Inventory"

    def add_arguments(self, parser):
        parser.add_argument("excel_path", type=str, help="Percorso del file .xlsx")
        parser.add_argument(
            "--sheet",
            action="append",
            required=True,
            help="Foglio da importare (ripetibile: --sheet Leo --sheet Nic)",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Esegue tutto e poi annulla: nessuna scrittura sul DB",
        )
        parser.add_argument(
            "--default-status",
            type=str,
            default=None,
            help="Chiave di stato da usare quando la colonna Stato è vuota (es. in_use)",
        )
        parser.add_argument(
            "--skip-errors",
            action="store_true",
            help="Importa comunque le righe valide anche se altre hanno errori",
        )

    # ------------------------------------------------------------------ setup

    def _load_lookups(self, default_status):
        self.types = {
            t.key.lower(): t
            for t in InventoryType.objects.filter(deleted_at__isnull=True, is_active=True)
        }
        self.statuses = {
            s.key.lower(): s
            for s in InventoryStatus.objects.filter(deleted_at__isnull=True, is_active=True)
        }
        self.default_status = None
        if default_status:
            self.default_status = self.statuses.get(default_status.strip().lower())
            if self.default_status is None:
                raise CommandError(
                    f"--default-status '{default_status}' non esiste. "
                    f"Validi: {sorted(self.statuses)}"
                )
        self.max_lengths = {
            f.name: f.max_length
            for f in Inventory._meta.get_fields()
            if getattr(f, "max_length", None) and f.name not in ENCRYPTED_FIELDS
        }
        self._customers = {}
        self._sites = {}

    def _customer(self, code):
        key = code.lower()
        if key not in self._customers:
            matches = list(
                Customer.objects.filter(deleted_at__isnull=True, code__iexact=code)[:2]
            )
            self._customers[key] = matches
        matches = self._customers[key]
        if not matches:
            raise ValueError(f"Customer con code '{code}' non trovato (tra i clienti attivi)")
        if len(matches) > 1:
            raise ValueError(f"Più clienti attivi con code '{code}'")
        return matches[0]

    def _site(self, customer, site_name):
        if customer.pk not in self._sites:
            self._sites[customer.pk] = list(
                Site.objects.filter(customer=customer, deleted_at__isnull=True)
            )
        sites = self._sites[customer.pk]
        wanted = _norm(site_name)
        for attr in ("display_name", "name"):
            matches = [s for s in sites if getattr(s, attr) and _norm(getattr(s, attr)) == wanted]
            if len(matches) == 1:
                return matches[0]
            if len(matches) > 1:
                raise ValueError(
                    f"Sito '{site_name}' ambiguo per '{customer.code}' "
                    f"(id {', '.join(str(s.pk) for s in matches)})"
                )
        available = sorted({s.display_name or s.name for s in sites})
        raise ValueError(
            f"Sito '{site_name}' non trovato per '{customer.code}'. "
            f"Disponibili: {available}"
        )

    # ------------------------------------------------------------------- run

    def handle(self, *args, **options):
        excel_path = options["excel_path"]
        sheets = options["sheet"]
        dry_run = options["dry_run"]
        skip_errors = options["skip_errors"]

        try:
            wb = openpyxl.load_workbook(excel_path, data_only=True, read_only=True)
        except FileNotFoundError:
            raise CommandError(f"File non trovato: {excel_path}")

        missing = [s for s in sheets if s not in wb.sheetnames]
        if missing:
            raise CommandError(f"Fogli non trovati: {missing}. Disponibili: {wb.sheetnames}")

        self._load_lookups(options["default_status"])

        self.created = 0
        self.monitors_created = 0
        self.skipped = []  # (foglio, riga, etichetta, motivo)
        self.errors = []  # (foglio, riga, etichetta, motivo)

        try:
            with transaction.atomic():
                for sheet_name in sheets:
                    self._import_sheet(sheet_name, wb[sheet_name])
                if dry_run:
                    raise _Rollback()
                if self.errors and not skip_errors:
                    raise _Rollback()
        except _Rollback:
            rolled_back = True
        else:
            rolled_back = False
        finally:
            wb.close()

        self._report(dry_run, rolled_back, skip_errors)

    def _import_sheet(self, sheet_name, ws):
        rows = ws.iter_rows(values_only=True)
        try:
            raw_headers = next(rows)
        except StopIteration:
            self.stdout.write(self.style.WARNING(f"[{sheet_name}] foglio vuoto"))
            return
        headers = [_clean(h) for h in raw_headers]

        missing = [c for c in REQUIRED_COLUMNS if c not in headers]
        if missing:
            raise CommandError(f"[{sheet_name}] colonne obbligatorie mancanti: {missing}")
        unknown = [h for h in headers if h and h not in KNOWN_COLUMNS]
        if unknown:
            self.stdout.write(
                self.style.WARNING(f"[{sheet_name}] colonne ignorate: {unknown}")
            )

        for i, row in enumerate(rows, start=2):  # riga 1 = intestazione
            data = {h: _clean(v) for h, v in zip(headers, row) if h}
            if all(v is None for v in data.values()):
                continue
            label = data.get("Nome") or data.get("Hostname") or f"riga {i}"
            try:
                self._import_row(sheet_name, i, label, data)
            except ValueError as exc:
                self.errors.append((sheet_name, i, label, str(exc)))

    def _import_row(self, sheet_name, i, label, data):
        problems = []

        customer = site = inv_type = inv_status = None
        code = data.get("Customer")
        if not code:
            problems.append("Customer mancante")
        else:
            try:
                customer = self._customer(code)
            except ValueError as exc:
                problems.append(str(exc))

        site_name = data.get("Sito")
        if customer is not None and site_name:
            try:
                site = self._site(customer, site_name)
            except ValueError as exc:
                problems.append(str(exc))

        tipo = data.get("Tipo")
        if not tipo:
            problems.append("Tipo mancante")
        else:
            inv_type = self.types.get(_norm_key(tipo))
            if inv_type is None:
                problems.append(f"Tipo '{tipo}' non esiste (validi: {sorted(self.types)})")

        stato = data.get("Stato")
        if not stato:
            inv_status = self.default_status
            if inv_status is None:
                problems.append("Stato mancante (usa --default-status per riempirlo)")
        else:
            inv_status = self.statuses.get(_norm_key(stato))
            if inv_status is None:
                problems.append(f"Stato '{stato}' non esiste (validi: {sorted(self.statuses)})")

        if not data.get("Nome"):
            problems.append("Nome mancante")

        payload = {field: data.get(col) for col, field in COLUMN_MAP.items()}
        for field, value in payload.items():
            limit = self.max_lengths.get(field)
            if value and limit and len(value) > limit:
                problems.append(f"'{field}' supera {limit} caratteri")

        if problems:
            raise ValueError("; ".join(problems))

        dupe_q = Q()
        if payload["hostname"]:
            dupe_q |= Q(hostname__iexact=payload["hostname"])
        if payload["serial_number"]:
            dupe_q |= Q(serial_number=payload["serial_number"])
        if payload["local_ip"]:
            dupe_q |= Q(local_ip=payload["local_ip"])
        if dupe_q:
            existing = Inventory.objects.filter(dupe_q, deleted_at__isnull=True).first()
            if existing is not None:
                matched = [
                    f
                    for f in ("hostname", "serial_number", "local_ip")
                    if payload[f]
                    and (getattr(existing, f) or "").lower() == payload[f].lower()
                ]
                self.skipped.append(
                    (sheet_name, i, label,
                     f"già presente come Inventory #{existing.pk} (match su: {', '.join(matched)})")
                )
                return

        inventory = Inventory.objects.create(
            customer=customer, site=site, type=inv_type, status=inv_status, **payload
        )
        self.created += 1

        for col, tipo_monitor in MONITOR_COLUMNS.items():
            value = data.get(col)
            if not value:
                continue
            for seriale in (s.strip() for s in re.split(r"[;,]", value)):
                if not seriale:
                    continue
                if Monitor.objects.filter(seriale=seriale, deleted_at__isnull=True).exists():
                    self.skipped.append(
                        (sheet_name, i, label, f"monitor {seriale} già presente, non ricreato")
                    )
                    continue
                Monitor.objects.create(
                    inventory=inventory,
                    seriale=seriale,
                    tipo=tipo_monitor,
                    stato=Monitor.Stato.IN_USO,
                )
                self.monitors_created += 1

    # ---------------------------------------------------------------- report

    def _report(self, dry_run, rolled_back, skip_errors):
        if self.skipped:
            self.stdout.write(self.style.WARNING(f"\nSaltati ({len(self.skipped)}):"))
            for sheet, riga, nome, msg in self.skipped:
                self.stdout.write(f"  - [{sheet}] riga {riga} ({nome}): {msg}")

        if self.errors:
            self.stdout.write(self.style.ERROR(f"\nErrori ({len(self.errors)}):"))
            for sheet, riga, nome, msg in self.errors:
                self.stdout.write(f"  - [{sheet}] riga {riga} ({nome}): {msg}")

        summary = f"{self.created} inventory, {self.monitors_created} monitor"
        if dry_run:
            self.stdout.write(self.style.SUCCESS(
                f"\n[DRY-RUN] Verrebbero importati: {summary}. Nessuna scrittura sul DB."
            ))
        elif rolled_back:
            self.stdout.write(self.style.ERROR(
                f"\nImport ANNULLATO per {len(self.errors)} errori: nessuna scrittura sul DB "
                f"(correggi il file oppure usa --skip-errors). Sarebbero stati: {summary}."
            ))
        else:
            self.stdout.write(self.style.SUCCESS(f"\nImportati: {summary}."))
            if self.errors and skip_errors:
                self.stdout.write(self.style.WARNING(
                    f"{len(self.errors)} righe con errori NON importate (--skip-errors)."
                ))
