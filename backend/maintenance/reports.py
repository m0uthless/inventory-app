"""Rapportini di manutenzione firmati: costanti e numerazione per azienda."""
from django.db import models


class ReportCompany(models.TextChoices):
    BIOTRON = "biotron", "Biotron S.p.A."
    MEDICAL_IMAGING = "medical_imaging", "Medical Imaging srl"


class InterventionType(models.TextChoices):
    WARRANTY = "warranty", "Riparazioni in garanzia"
    OUT_OF_WARRANTY = "out_of_warranty", "Riparazione fuori garanzia"
    INSTALLATION = "installation", "Installazione, collaudo e training"
    CONTRACT = "contract", "Riparazione su contratto"


class InterventionPlace(models.TextChoices):
    IN_HOUSE = "in_house", "In sede"
    ON_SITE = "on_site", "Presso il cliente"
    PICKUP = "pickup", "Ritiro apparecchio"
    OTHER = "other", "Altro"


def setting_key(company: str) -> str:
    return f"maintenance.report_next_{company}"


def last_number(company: str) -> int:
    """Ultimo numero assegnato all'azienda (0 se nessuno)."""
    from .models import ReportCounter

    return ReportCounter.objects.filter(company=company).values_list("last_number", flat=True).first() or 0


def allocate_number(company: str) -> int:
    """Prossimo numero dell'azienda. Da chiamare dentro `transaction.atomic()`."""
    from core.app_settings import get_setting

    from .models import ReportCounter

    ReportCounter.objects.get_or_create(company=company)
    counter = ReportCounter.objects.select_for_update().get(company=company)
    n = max(counter.last_number + 1, int(get_setting(setting_key(company))))
    counter.last_number = n
    counter.save(update_fields=["last_number"])
    return n
