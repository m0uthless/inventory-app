from django.db import models
from core.models import TimeStampedModel, InventoryType
from crm.models import Customer
from .reports import ReportCompany, InterventionType, InterventionPlace  # noqa: F401


class Tech(TimeStampedModel):
    first_name = models.CharField(max_length=128)
    last_name = models.CharField(max_length=128)
    email = models.EmailField()
    phone = models.CharField(max_length=32, null=True, blank=True)
    notes = models.TextField(null=True, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        verbose_name = "Tecnico"
        verbose_name_plural = "Tecnici"

    def __str__(self):
        return f"{self.first_name} {self.last_name}".strip()


class ScheduleType(models.TextChoices):
    INTERVAL   = "interval",   "Interval"
    FIXED_DATE = "fixed_date", "Fixed date"


class IntervalUnit(models.TextChoices):
    DAYS   = "days",   "Days"
    WEEKS  = "weeks",  "Weeks"
    MONTHS = "months", "Months"
    YEARS  = "years",  "Years"


class PlanTarget(models.TextChoices):
    INVENTORY = "inventory", "Inventari"
    DEVICE    = "device",    "Device"


class MaintenancePlan(TimeStampedModel):
    """
    Un piano di manutenzione è legato a un Customer. Con target=inventory si applica
    a tutti gli inventory attivi di quei tipi del cliente; con target=device copre i
    device scelti uno per uno (MaintenancePlanDevice). Spec 2026-11-22.
    """
    target = models.CharField(max_length=16, choices=PlanTarget.choices, default=PlanTarget.INVENTORY)
    customer = models.ForeignKey(
        Customer,
        on_delete=models.PROTECT,
        related_name="maintenance_plans",
    )
    inventory_types = models.ManyToManyField(
        InventoryType,
        related_name="maintenance_plans",
        blank=True,
    )
    title = models.CharField(max_length=255)
    # Area del piano (decisione di Fede del 21/11): visibilità e modifica come le issue.
    area = models.ForeignKey(
        "attendance.LeaveArea", on_delete=models.SET_NULL, null=True, blank=True,
        related_name="maintenance_plans", verbose_name="Area",
    )

    schedule_type = models.CharField(max_length=16, choices=ScheduleType.choices)

    # Usati quando schedule_type = "interval"
    interval_unit  = models.CharField(max_length=16, choices=IntervalUnit.choices, null=True, blank=True)
    interval_value = models.PositiveIntegerField(null=True, blank=True)

    # Usati quando schedule_type = "fixed_date"
    fixed_month = models.PositiveSmallIntegerField(null=True, blank=True)
    fixed_day   = models.PositiveSmallIntegerField(null=True, blank=True)

    # Data prevista — inseribile manualmente oppure auto-calcolata dal frontend/backend
    next_due_date = models.DateField()

    alert_days_before = models.PositiveIntegerField(default=14)
    is_active = models.BooleanField(default=True)

    notes       = models.TextField(null=True, blank=True)
    custom_fields = models.JSONField(null=True, blank=True)

    class Meta:
        verbose_name = "Piano manutenzione"
        verbose_name_plural = "Piani manutenzioni"
        permissions = [("view_all_areas", "Vede la manutenzione di tutte le aree")]

    def __str__(self):
        return f"{self.customer_id} - {self.title}"

    # ---------- helpers ----------

    def covered_inventories(self):
        """Restituisce gli inventory attivi del customer coperti da questo piano."""
        from inventory.models import Inventory
        type_ids = self.inventory_types.values_list("id", flat=True)
        return Inventory.objects.filter(
            customer=self.customer,
            type_id__in=type_ids,
            deleted_at__isnull=True,
        )


class MaintenanceResult(models.TextChoices):
    OK          = "ok",          "OK"
    KO          = "ko",          "KO"
    PARTIAL     = "partial",     "Partial"
    NOT_PLANNED = "not_planned", "Non prevista"


class MaintenanceEvent(TimeStampedModel):
    """
    Rapportino di esecuzione: piano come contesto, inventory specifico come oggetto.
    """
    plan      = models.ForeignKey(MaintenancePlan, on_delete=models.PROTECT, related_name="events")
    # Esattamente uno tra inventory e device (vincolo ck_maint_event_one_target).
    inventory = models.ForeignKey("inventory.Inventory", on_delete=models.PROTECT, related_name="maintenance_events", null=True, blank=True)
    device    = models.ForeignKey("device.Device", on_delete=models.PROTECT, related_name="maintenance_events", null=True, blank=True)

    performed_at = models.DateField()
    result       = models.CharField(max_length=16, choices=MaintenanceResult.choices)

    tech       = models.ForeignKey(Tech, on_delete=models.PROTECT, related_name="events", null=True, blank=True)
    created_by = models.ForeignKey("auth.User", on_delete=models.SET_NULL, null=True, blank=True, related_name="maintenance_events_created")
    notes    = models.TextField(null=True, blank=True)
    pdf_file = models.FileField(upload_to="maintenance_events/", null=True, blank=True)
    # Rapportino firmato unico per più sistemi: gli interventi oltre al primo (quello di
    # `MaintenanceReport.event`) puntano qui; il PDF è lo stesso, copiato su ognuno.
    signed_with = models.ForeignKey(
        "MaintenanceReport", null=True, blank=True, on_delete=models.PROTECT, related_name="extra_events",
    )

    class Meta:
        verbose_name = "Rapportino"
        verbose_name_plural = "Rapportini"
        constraints = [
            models.CheckConstraint(
                condition=(
                    models.Q(inventory__isnull=False, device__isnull=True)
                    | models.Q(inventory__isnull=True, device__isnull=False)
                ),
                name="ck_maint_event_one_target",
            )
        ]

    def __str__(self):
        target = f"inv {self.inventory_id}" if self.inventory_id else f"dev {self.device_id}"
        return f"{self.plan_id} / {target} - {self.performed_at} - {self.result}"


class MaintenancePlanInventory(TimeStampedModel):
    """
    Tabella pivot esplicita tra MaintenancePlan e Inventory.
    Ogni riga rappresenta un singolo device coperto dal piano.
    due_date_override permette di sovrascrivere next_due_date del piano
    per quel singolo inventory; se NULL eredita la data del piano.
    """
    plan = models.ForeignKey(
        MaintenancePlan,
        on_delete=models.CASCADE,
        related_name="plan_inventories",
    )
    inventory = models.ForeignKey(
        "inventory.Inventory",
        on_delete=models.CASCADE,
        related_name="plan_memberships",
    )
    due_date_override = models.DateField(null=True, blank=True)
    notes = models.TextField(null=True, blank=True)

    class Meta:
        verbose_name = "Inventory nel piano"
        verbose_name_plural = "Inventory nel piano"
        constraints = [
            models.UniqueConstraint(
                fields=["plan", "inventory"],
                condition=models.Q(deleted_at__isnull=True),
                name="ux_plan_inventory_active",
            )
        ]

    def __str__(self):
        return f"Piano {self.plan_id} / Inventory {self.inventory_id}"

    @property
    def effective_due_date(self):
        """Ritorna l'override se presente, altrimenti la data del piano."""
        return self.due_date_override or self.plan.next_due_date


class MaintenancePlanDevice(TimeStampedModel):
    """Device coperto da un piano con target=device: è la lista dei membri del piano.
    due_date_override sposta la scadenza di quel device; se NULL vale quella del piano."""
    plan = models.ForeignKey(MaintenancePlan, on_delete=models.CASCADE, related_name="plan_devices")
    device = models.ForeignKey("device.Device", on_delete=models.CASCADE, related_name="maintenance_memberships")
    due_date_override = models.DateField(null=True, blank=True)
    notes = models.TextField(null=True, blank=True)

    class Meta:
        verbose_name = "Device nel piano"
        verbose_name_plural = "Device nel piano"
        constraints = [
            models.UniqueConstraint(
                fields=["plan", "device"],
                condition=models.Q(deleted_at__isnull=True),
                name="ux_plan_device_active",
            )
        ]

    def __str__(self):
        return f"Piano {self.plan_id} / Device {self.device_id}"

    @property
    def effective_due_date(self):
        return self.due_date_override or self.plan.next_due_date


class NotificationStatus(models.TextChoices):
    SENT   = "sent",   "Sent"
    FAILED = "failed", "Failed"


class MaintenanceNotification(TimeStampedModel):
    plan      = models.ForeignKey(MaintenancePlan, on_delete=models.PROTECT, related_name="notifications")
    inventory = models.ForeignKey("inventory.Inventory", on_delete=models.PROTECT, related_name="notifications")

    due_date  = models.DateField()
    sent_at   = models.DateTimeField(auto_now_add=True)

    recipient_internal = models.EmailField()
    recipient_tech     = models.EmailField()

    status        = models.CharField(max_length=16, choices=NotificationStatus.choices)
    error_message = models.TextField(null=True, blank=True)

    class Meta:
        verbose_name = "Notifica manutenzione"
        verbose_name_plural = "Notifiche manutenzioni"

        constraints = [
            models.UniqueConstraint(
                fields=["plan", "inventory", "due_date"],
                condition=models.Q(deleted_at__isnull=True),
                name="ux_maint_notif_plan_inv_due_active",
            )
        ]

    def __str__(self):
        return f"{self.plan_id} / {self.inventory_id} {self.due_date} {self.status}"


class ReportCounter(models.Model):
    """Ultimo numero di rapportino assegnato, per azienda."""
    company = models.CharField(max_length=32, unique=True, choices=ReportCompany.choices)
    last_number = models.PositiveIntegerField(default=0)

    class Meta:
        verbose_name = "Contatore rapportini"
        verbose_name_plural = "Contatori rapportini"

    def __str__(self):
        return f"{self.company}: {self.last_number}"


class MaintenanceReport(TimeStampedModel):
    """Rapportino di intervento firmato dal telefono: su un evento di manutenzione oppure su un PO."""
    event = models.OneToOneField(MaintenanceEvent, null=True, blank=True, on_delete=models.PROTECT, related_name="report")
    purchase_order = models.ForeignKey(
        "purchaseorders.PurchaseOrderEntry", null=True, blank=True, on_delete=models.PROTECT, related_name="signed_reports",
    )
    performed_at = models.DateField()
    # Solo per i rapportini su PO: quelli di manutenzione tengono il PDF in MaintenanceEvent.pdf_file.
    pdf_file = models.FileField(upload_to="maintenance_reports/", blank=True)
    company = models.CharField(max_length=32, choices=ReportCompany.choices)
    number = models.PositiveIntegerField()
    client_uuid = models.UUIDField(unique=True)

    intervention_type = models.CharField(max_length=32, choices=InterventionType.choices)
    request_text = models.TextField(blank=True)
    request_date = models.DateField(null=True, blank=True)
    work_done = models.TextField(blank=True)
    # [{"type", "model", "serial"}]
    instruments = models.JSONField(default=list, blank=True)
    # [str]
    spare_parts = models.JSONField(default=list, blank=True)

    place = models.CharField(max_length=16, choices=InterventionPlace.choices)
    place_other = models.CharField(max_length=255, blank=True)
    start_time = models.TimeField(null=True, blank=True)
    end_time = models.TimeField(null=True, blank=True)
    hours_text = models.CharField(max_length=64, blank=True)
    km = models.PositiveIntegerField(null=True, blank=True)

    # Istantanea al momento della firma
    customer_name = models.CharField(max_length=255)
    customer_address = models.TextField(blank=True)
    device_text = models.TextField(blank=True)
    tech_name = models.CharField(max_length=255)
    customer_signer_name = models.CharField(max_length=255)

    tech_signature = models.ImageField(upload_to="maintenance_reports/")
    customer_signature = models.ImageField(upload_to="maintenance_reports/")
    signed_at = models.DateTimeField()
    created_by = models.ForeignKey("auth.User", on_delete=models.SET_NULL, null=True, blank=True, related_name="maintenance_reports_created")

    class Meta:
        verbose_name = "Rapportino firmato"
        verbose_name_plural = "Rapportini firmati"
        constraints = [
            models.UniqueConstraint(fields=["company", "number"], name="uq_maint_report_company_number"),
            models.CheckConstraint(
                condition=(models.Q(event__isnull=False, purchase_order__isnull=True)
                           | models.Q(event__isnull=True, purchase_order__isnull=False)),
                name="ck_maint_report_one_target",
            ),
            models.UniqueConstraint(
                fields=["purchase_order"],
                condition=models.Q(purchase_order__isnull=False, deleted_at__isnull=True),
                name="uq_po_active_report",
            ),
        ]

    def save(self, *args, **kwargs):
        if self.performed_at is None and self.event_id:
            self.performed_at = self.event.performed_at
        super().save(*args, **kwargs)

    @property
    def pdf_field(self):
        return self.event.pdf_file if self.event_id else self.pdf_file

    def __str__(self):
        return f"Rapportino {self.company} n. {self.number}"


def signed_events_q(prefix: str = "") -> models.Q:
    """Interventi con un rapportino firmato: il primo (`report`) o gli altri dello stesso rapportino."""
    return models.Q(**{f"{prefix}report__isnull": False}) | models.Q(**{f"{prefix}signed_with__isnull": False})
