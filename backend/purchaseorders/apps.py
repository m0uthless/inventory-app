from django.apps import AppConfig


class PurchaseOrdersConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name  = "purchaseorders"
    label = "purchaseorders"
    verbose_name = "Purchase Order"

    def ready(self):
        from django.contrib.auth import get_user_model
        from django.db.models.signals import post_save

        from .report_requests import cancel_for_deactivated_user

        post_save.connect(cancel_for_deactivated_user, sender=get_user_model(), dispatch_uid="po_report_requests_deactivated")
