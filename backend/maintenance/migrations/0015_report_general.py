"""Il rapportino firmato può stare anche su un PO: event nullable, purchase_order, performed_at, pdf_file."""
import django.db.models.deletion
from django.db import migrations, models


def _backfill(apps, schema_editor):
    Report = apps.get_model("maintenance", "MaintenanceReport")
    for rep in Report.objects.filter(event__isnull=False).select_related("event"):
        rep.performed_at = rep.event.performed_at
        rep.save(update_fields=["performed_at"])


class Migration(migrations.Migration):

    dependencies = [
        ("maintenance", "0014_clear_consumed_overrides"),
        ("purchaseorders", "0009_purchaseorderentry_area"),
    ]

    operations = [
        migrations.AlterField(
            model_name="maintenancereport",
            name="event",
            field=models.OneToOneField(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name="report", to="maintenance.maintenanceevent"),
        ),
        migrations.AddField(
            model_name="maintenancereport",
            name="purchase_order",
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name="signed_reports", to="purchaseorders.purchaseorderentry"),
        ),
        migrations.AddField(
            model_name="maintenancereport",
            name="pdf_file",
            field=models.FileField(blank=True, upload_to="maintenance_reports/"),
        ),
        migrations.AddField(
            model_name="maintenancereport",
            name="performed_at",
            field=models.DateField(null=True),
        ),
        migrations.RunPython(_backfill, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="maintenancereport",
            name="performed_at",
            field=models.DateField(),
        ),
        migrations.AddConstraint(
            model_name="maintenancereport",
            constraint=models.CheckConstraint(
                condition=models.Q(("event__isnull", False), ("purchase_order__isnull", True))
                | models.Q(("event__isnull", True), ("purchase_order__isnull", False)),
                name="ck_maint_report_one_target",
            ),
        ),
        migrations.AddConstraint(
            model_name="maintenancereport",
            constraint=models.UniqueConstraint(
                condition=models.Q(("deleted_at__isnull", True), ("purchase_order__isnull", False)),
                fields=("purchase_order",), name="uq_po_active_report",
            ),
        ),
    ]
