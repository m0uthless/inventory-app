"""Il vecchio seed_defaults rimetteva l'etichetta «Medial Imaging» (refuso) al
vendor del cliente: i contratti che l'hanno ereditata come Società passano alla
voce dell'elenco «Vendor», «Medical Imaging» (spec 2026-11-21)."""
from django.db import migrations


def forwards(apps, schema_editor):
    Contract = apps.get_model("contracts", "Contract")
    Contract.objects.filter(company="Medial Imaging").update(company="Medical Imaging")


class Migration(migrations.Migration):

    dependencies = [
        ("contracts", "0005_company_text"),
    ]

    operations = [
        migrations.RunPython(forwards, migrations.RunPython.noop),
    ]
