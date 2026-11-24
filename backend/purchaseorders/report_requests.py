"""Richiesta del rapporto d'intervento di un PO: servizi usati dall'API dei PO e da quella del tecnico.

Le notifiche sono solo in-app (nessuna email) e hanno `source_key=str(richiesta.id)`.
"""
from __future__ import annotations

from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from notifications.models import Notification, NotificationType

from .models import PurchaseOrderEntry, PurchaseOrderReportRequest, PurchaseOrderReportRequestStatus

_OPEN = PurchaseOrderReportRequestStatus.OPEN


def user_label(user) -> str:
    if user is None:
        return ""
    return f"{user.first_name} {user.last_name}".strip() or user.username


def can_receive(user) -> bool:
    """Attivo e con accesso ad Archie (`core.access_archie` o superuser)."""
    if user is None or not user.is_active:
        return False
    return bool(user.is_superuser or user.has_perm("core.access_archie"))


def customer_label(entry) -> str:
    """Ragione sociale del cliente: anagrafica, altrimenti segnaposto, altrimenti vuoto."""
    if entry.customer_id:
        return entry.customer.name
    return entry.customer_placeholder or ""


def _po_label(entry) -> str:
    return f"PO {entry.purchase_order}" if entry.purchase_order else f"Offerta del {entry.offer_date:%d/%m/%Y}"


def _subtitle(entry) -> str:
    return f"{customer_label(entry) or entry.client_name} · {_po_label(entry)}"


def _drop_notifications(req, *, only_unread: bool) -> None:
    qs = Notification.objects.filter(notification_type=NotificationType.PO_REPORT_REQUEST, source_key=str(req.id))
    if only_unread:
        qs = qs.filter(is_read=False)
    qs.delete()


def _notify_technician(req) -> None:
    if req.assigned_to_id is None:
        return
    Notification.objects.update_or_create(
        recipient_id=req.assigned_to_id,
        notification_type=NotificationType.PO_REPORT_REQUEST,
        source_key=str(req.id),
        defaults={
            "title": "Rapporto d'intervento da fare",
            "subtitle": _subtitle(req.entry),
            "link": f"/m/rapportino/po/{req.id}",
            "event_date": timezone.localdate(),
            "is_read": False,
            "read_at": None,
        },
    )


def open_request(entry: PurchaseOrderEntry, by) -> PurchaseOrderReportRequest:
    follower = entry.followed_by
    if follower is None:
        raise ValidationError({"detail": "Prima scegli chi segue il PO."})
    if not can_receive(follower):
        raise ValidationError({"detail": f"{user_label(follower)} non può entrare in Archie."})
    if entry.signed_reports.filter(deleted_at__isnull=True).exists():
        raise ValidationError({"detail": "Il PO ha già un rapportino firmato."})
    if entry.report_requests.filter(status=_OPEN).exists():
        raise ValidationError({"detail": "C'è già una richiesta aperta."})
    try:
        with transaction.atomic():
            req = PurchaseOrderReportRequest.objects.create(
                entry=entry, requested_by=by, assigned_to=follower, status=_OPEN,
            )
    except IntegrityError:
        raise ValidationError({"detail": "C'è già una richiesta aperta."})
    _notify_technician(req)
    return req


def cancel_request(req: PurchaseOrderReportRequest, by=None) -> None:
    if req.status != _OPEN:
        return
    req.status = PurchaseOrderReportRequestStatus.CANCELLED
    req.save(update_fields=["status", "updated_at"])
    _drop_notifications(req, only_unread=True)


def _open_for(entry):
    return entry.report_requests.filter(status=_OPEN).select_related("entry", "assigned_to").first()


def cancel_open_request(entry: PurchaseOrderEntry) -> None:
    req = _open_for(entry)
    if req is not None:
        cancel_request(req, None)


def reassign_open_request(entry: PurchaseOrderEntry) -> None:
    """«Seguito da» cambiato: la richiesta aperta passa al nuovo (se può riceverla), altrimenti si annulla."""
    req = _open_for(entry)
    if req is None:
        return
    new = entry.followed_by
    if new is None or not can_receive(new):
        cancel_request(req, None)
        return
    if req.assigned_to_id == new.id:
        return
    # Anche una notifica già letta del vecchio assegnatario non ha più senso.
    _drop_notifications(req, only_unread=False)
    req.assigned_to = new
    req.save(update_fields=["assigned_to", "updated_at"])
    _notify_technician(req)


def mark_done(req: PurchaseOrderReportRequest, report) -> None:
    req.status = PurchaseOrderReportRequestStatus.DONE
    req.done_at = timezone.now()
    req.report = report
    req.save(update_fields=["status", "done_at", "report", "updated_at"])
    _drop_notifications(req, only_unread=True)
    if req.requested_by_id:
        Notification.objects.update_or_create(
            recipient_id=req.requested_by_id,
            notification_type=NotificationType.PO_REPORT_SIGNED,
            source_key=str(req.id),
            defaults={
                "title": "Rapporto d'intervento firmato",
                "subtitle": _subtitle(req.entry),
                "link": f"/purchase-orders?apri={req.entry_id}",
                "event_date": timezone.localdate(),
                "is_read": False,
                "read_at": None,
            },
        )


def cancel_for_deactivated_user(sender, instance, **kwargs) -> None:
    """Utente disattivato: le sue richieste aperte si annullano."""
    if instance.is_active:
        return
    for req in PurchaseOrderReportRequest.objects.filter(assigned_to=instance, status=_OPEN).select_related("entry"):
        cancel_request(req, None)
