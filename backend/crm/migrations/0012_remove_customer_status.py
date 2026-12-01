"""Il vendor non è più un dato del cliente (spec 2026-11-21)."""
from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("crm", "0011_contact_one_primary_constraints"),
        # La Società dei contratti non punta più a core.CustomerStatus.
        ("contracts", "0005_company_text"),
    ]

    operations = [
        migrations.RemoveField(model_name="customer", name="status"),
    ]
