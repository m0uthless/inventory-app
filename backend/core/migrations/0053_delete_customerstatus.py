"""Via il lookup del vendor del cliente (spec 2026-11-21)."""
from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("core", "0052_dashboard_issue_trend"),
        ("crm", "0012_remove_customer_status"),
        ("contracts", "0005_company_text"),
    ]

    operations = [
        migrations.DeleteModel(name="CustomerStatus"),
    ]
