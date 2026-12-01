"""maintenance/api/helpers.py — funzioni di calcolo date condivise.

compute_next_due_date: calcola next_due_date da schedule_type + parametri.
_add_months: helper per sommare mesi rispettando i giorni di fine mese.
"""
# mypy: disable-error-code=annotation-unchecked
import calendar
from datetime import date, timedelta

from django.db.models import OuterRef, Subquery, Count
from django.utils import timezone

from rest_framework import serializers, viewsets
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from rest_framework.decorators import action
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.response import Response
from django_filters.rest_framework import DjangoFilterBackend

from core.models import InventoryType
from core.permissions import CanRestoreModelPermission, CanPurgeModelPermission
from core.mixins import SoftDeleteAuditMixin, CustomFieldsValidationMixin
from core.soft_delete import apply_soft_delete_filters
from core.purge_policy import try_purge_instance
from core.restore_policy import get_restore_block_reason, split_restorable
from audit.utils import log_event
from maintenance.models import (
    Tech,
    MaintenancePlan,
    MaintenanceEvent,
    MaintenanceNotification,
)


def _add_months(d: date, months: int) -> date:
    """Aggiunge `months` mesi a una data, clampando al last day del mese."""
    total_months = d.month - 1 + months
    year  = d.year + total_months // 12
    month = total_months % 12 + 1
    day   = min(d.day, calendar.monthrange(year, month)[1])
    return date(year, month, day)


def compute_next_due_date(
    schedule_type: str,
    interval_value: int | None,
    interval_unit: str | None,
    fixed_month: int | None,
    fixed_day: int | None,
    reference_year: int | None = None,
) -> date | None:
    """
    Calcola la data prevista automaticamente.

    - interval: 01/01/<year> + interval - 1 giorno
      es. 6 mesi → 30/06  |  1 anno → 31/12  |  3 mesi → 31/03
    - fixed_date: fixed_day/fixed_month/<year>
    """
    today = date.today()
    year  = reference_year or today.year

    if schedule_type == "interval":
        if not interval_value or not interval_unit:
            return None
        start = date(year, 1, 1)
        if interval_unit == "days":
            return start + timedelta(days=interval_value) - timedelta(days=1)
        if interval_unit == "weeks":
            return start + timedelta(weeks=interval_value) - timedelta(days=1)
        if interval_unit == "months":
            return _add_months(start, interval_value) - timedelta(days=1)
        if interval_unit == "years":
            return _add_months(start, interval_value * 12) - timedelta(days=1)
        return None

    if schedule_type == "fixed_date":
        if not fixed_month or not fixed_day:
            return None
        try:
            return date(year, fixed_month, fixed_day)
        except ValueError:
            return None

    return None




def recalculate_plan_due_date(event) -> None:
    """
    Dopo la creazione di un rapportino, avanza next_due_date del piano
    alla prossima scadenza FUTURA rispetto a performed_at.

    Strategia: prova a calcolare la data partendo dall'anno di performed_at;
    se il risultato è <= performed_at, prova l'anno successivo, e così via
    fino a trovare una data strettamente futura (max 5 anni avanti per sicurezza).
    Questo è corretto anche per intervalli sub-annuali (es. semestrale).
    Usata dalla creazione dei rapportini e dal rapportino firmato.
    """
    plan = event.plan
    ref_year = event.performed_at.year
    next_date = None

    for year_offset in range(6):  # prova anno+0, anno+1, … anno+5
        candidate = compute_next_due_date(
            plan.schedule_type,
            plan.interval_value,
            plan.interval_unit,
            plan.fixed_month,
            plan.fixed_day,
            reference_year=ref_year + year_offset,
        )
        if candidate and candidate > event.performed_at:
            next_date = candidate
            break

    if next_date and next_date > plan.next_due_date:
        plan.next_due_date = next_date
        plan.save(update_fields=["next_due_date", "updated_at"])


# ── Scadenze spostate (override) ──────────────────────────────────────────────

DONE_RESULTS = ("ok", "ko", "not_planned")


def cycle_start(due: date, plan) -> date:
    """Inizio del ciclo che termina in `due` (una cadenza del piano prima). Fisso o
    senza cadenza → un anno prima. Stdlib pura (usata anche dalle Scadenze)."""
    if plan.schedule_type == "interval" and plan.interval_value and plan.interval_unit:
        val, unit = plan.interval_value, plan.interval_unit
        if unit == "days":
            return due - timedelta(days=val)
        if unit == "weeks":
            return due - timedelta(weeks=val)
        if unit == "months":
            return _add_months(due, -val)
        if unit == "years":
            try:
                return date(due.year - val, due.month, due.day)
            except ValueError:
                return date(due.year - val, due.month, 28)
    try:
        return date(due.year - 1, due.month, due.day)
    except ValueError:
        return date(due.year - 1, due.month, 28)


def _override_membership(event):
    from maintenance.models import MaintenancePlanDevice, MaintenancePlanInventory
    if event.device_id:
        return MaintenancePlanDevice.objects.filter(plan_id=event.plan_id, device_id=event.device_id, deleted_at__isnull=True).first()
    return MaintenancePlanInventory.objects.filter(plan_id=event.plan_id, inventory_id=event.inventory_id, deleted_at__isnull=True).first()


def consume_override(event) -> None:
    """Un rapportino fatto (ok, ko, non prevista) chiude la scadenza spostata del suo asset:
    l'override vale per una sola esecuzione, poi l'asset torna a seguire il piano.
    Un rapportino di un ciclo precedente allo spostamento non lo tocca; il parziale nemmeno."""
    if event.result not in DONE_RESULTS:
        return
    m = _override_membership(event)
    if not m or not m.due_date_override:
        return
    if event.performed_at < cycle_start(m.due_date_override, event.plan):
        return
    m.due_date_override = None
    m.save(update_fields=["due_date_override", "updated_at"])

