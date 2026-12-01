"""wiki/api/systems.py — Sistemi della Wiki (card «Sistemi» del banco, campo «Sistema» delle pagine).

Si leggono con il permesso di vedere la Wiki; si gestiscono con gli stessi permessi
delle cartelle, così non servono permessi nuovi da dare ai gruppi.
"""
from __future__ import annotations

from typing import ClassVar

from rest_framework import serializers, viewsets
from rest_framework.permissions import SAFE_METHODS, BasePermission, IsAuthenticated

from audit.utils import log_event
from core.mixins import SoftDeleteAuditMixin
from core.soft_delete import apply_soft_delete_filters
from portal.permissions import IsInternalOrPortalDedicatedApp
from wiki.models import WikiSystem

_WRITE_PERM = {"POST": "wiki.add_wikicategory", "PUT": "wiki.change_wikicategory", "PATCH": "wiki.change_wikicategory", "DELETE": "wiki.delete_wikicategory"}


class WikiSystemPermission(BasePermission):
    message = "Non puoi gestire i sistemi della Wiki."

    def has_permission(self, request, view):
        user = request.user
        if request.method in SAFE_METHODS:
            return user.has_perm("wiki.view_wikipage")
        return user.has_perm(_WRITE_PERM.get(request.method, "wiki.change_wikicategory"))


class WikiSystemSerializer(serializers.ModelSerializer):
    class Meta:
        model = WikiSystem
        fields = ["id", "name", "description", "sort_order", "created_at", "updated_at", "deleted_at"]


class WikiSystemViewSet(SoftDeleteAuditMixin, viewsets.ModelViewSet):
    serializer_class = WikiSystemSerializer
    # Esplicite: la barriera Portal/Archie va ripetuta quando si dichiarano permission_classes.
    permission_classes = [IsAuthenticated, IsInternalOrPortalDedicatedApp, WikiSystemPermission]
    filterset_fields: ClassVar[list[str]] = []
    ordering = ["sort_order", "name"]

    def get_queryset(self):
        qs = WikiSystem.objects.all().order_by("sort_order", "name")
        return apply_soft_delete_filters(qs, request=self.request, action_name=getattr(self, "action", ""))

    def perform_create(self, serializer):
        instance = serializer.save()
        log_event(actor=self.request.user, action="create", instance=instance, request=self.request)

    def perform_update(self, serializer):
        instance = serializer.save()
        log_event(actor=self.request.user, action="update", instance=instance, request=self.request)

    def perform_destroy(self, instance):
        # Le pagine restano: perdono solo il sistema.
        instance.pages.update(system=None)
        super().perform_destroy(instance)
