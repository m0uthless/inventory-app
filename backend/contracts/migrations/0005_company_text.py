"""Società del contratto: da FK verso core.CustomerStatus al nome come testo,
scelto dall'elenco «Vendor» delle Impostazioni (spec 2026-11-21)."""
from django.db import migrations, models


def forwards(apps, schema_editor):
    Contract = apps.get_model("contracts", "Contract")
    for c in Contract.objects.filter(company__isnull=False).select_related("company"):
        Contract.objects.filter(pk=c.pk).update(company_name=(c.company.label or "").strip()[:64])


class Migration(migrations.Migration):

    dependencies = [
        ("contracts", "0004_contractreminder"),
    ]

    operations = [
        migrations.AddField(
            model_name="contract",
            name="company_name",
            field=models.CharField(blank=True, default="", max_length=64, verbose_name="Società"),
        ),
        migrations.RunPython(forwards, migrations.RunPython.noop),
        migrations.RemoveField(model_name="contract", name="company"),
        migrations.RenameField(model_name="contract", old_name="company_name", new_name="company"),
    ]
