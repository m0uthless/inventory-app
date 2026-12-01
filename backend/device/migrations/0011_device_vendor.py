"""Vendor sul device: solo i device con un vendor in elenco esistono in Archie (spec 2026-11-21)."""
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("device", "0010_devicewifi_mac_address_validator"),
    ]

    operations = [
        migrations.AddField(
            model_name="device",
            name="vendor",
            field=models.CharField(blank=True, default="", max_length=64, verbose_name="Vendor"),
        ),
    ]
