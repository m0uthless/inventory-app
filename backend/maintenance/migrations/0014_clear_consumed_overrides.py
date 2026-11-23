"""Toglie le scadenze spostate (override) già superate da un rapportino fatto.

Fino a questa versione l'override restava anche dopo il rapportino e, se il piano era già
avanzato al ciclo successivo, l'asset restava tra le scadute. Stessa regola di
maintenance.api.helpers.consume_override, con i modelli storici.
"""
from django.db import migrations

DONE_RESULTS = ("ok", "ko", "not_planned")


def _clear(apps, schema_editor):
    from maintenance.api.helpers import cycle_start  # funzione pura: legge solo i campi del piano

    Event = apps.get_model("maintenance", "MaintenanceEvent")
    for model_name, field in (("MaintenancePlanInventory", "inventory_id"), ("MaintenancePlanDevice", "device_id")):
        Model = apps.get_model("maintenance", model_name)
        for m in Model.objects.filter(due_date_override__isnull=False, deleted_at__isnull=True).select_related("plan"):
            done = Event.objects.filter(
                plan_id=m.plan_id, deleted_at__isnull=True, result__in=DONE_RESULTS,
                performed_at__gte=cycle_start(m.due_date_override, m.plan),
                **{field: getattr(m, field)},
            ).exists()
            if done:
                m.due_date_override = None
                m.save(update_fields=["due_date_override", "updated_at"])


class Migration(migrations.Migration):

    dependencies = [
        ("maintenance", "0013_maintenance_report"),
    ]

    operations = [
        migrations.RunPython(_clear, migrations.RunPython.noop),
    ]
