"""wiki/api/pages.py — WikiPage serializer + ViewSet."""
from __future__ import annotations

from django.utils import timezone
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework import status as drf_status
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework.filters import SearchFilter, OrderingFilter

from core.permissions import CanRestoreModelPermission
from core.mixins import SoftDeleteAuditMixin, RestoreActionMixin
from core.soft_delete import apply_soft_delete_filters
from audit.utils import log_event, to_change_value_for_field

import io
import re
from html import unescape
from django.db import models as django_models
from django.http import HttpResponse
from django.conf import settings
from rest_framework.permissions import IsAuthenticated
from wiki.models import WikiPage, WikiPageFavorite, WikiPageKind, WikiPageRating, WikiPageRevision, WikiPageVisit
from wiki.structure import build_markdown, clean_structure
from portal.permissions import IsInternalOrPortalDedicatedApp
from wiki.api.helpers import _markdown_to_html, _markdown_to_plain_text, _slug_is_available, _suggest_available_slug
from wiki.api.stats import invalidate_wiki_stats_cache

class WikiPageSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True)
    system_name = serializers.CharField(source="system.name", read_only=True, default=None)
    average_rating = serializers.SerializerMethodField()
    rating_count = serializers.SerializerMethodField()
    current_user_rating = serializers.SerializerMethodField()
    is_favorite = serializers.SerializerMethodField()
    favorited_at = serializers.SerializerMethodField()
    attachment_count = serializers.SerializerMethodField()
    created_by_username = serializers.SerializerMethodField()
    updated_by_username = serializers.SerializerMethodField()

    def get_average_rating(self, obj):
        value = getattr(obj, "average_rating", None)
        if value is None:
            value = obj.ratings.aggregate(avg=django_models.Avg("rating"))["avg"]
        return round(float(value), 1) if value is not None else None

    def get_rating_count(self, obj):
        value = getattr(obj, "rating_count", None)
        if value is None:
            value = obj.ratings.count()
        return int(value or 0)

    def get_current_user_rating(self, obj):
        prefetched = getattr(obj, "_current_user_ratings", None)
        if prefetched is not None:
            return prefetched[0].rating if prefetched else None

        request = self.context.get("request")
        user = getattr(request, "user", None)
        if not user or not user.is_authenticated:
            return None

        return obj.ratings.filter(user=user).values_list("rating", flat=True).first()

    def _current_user_favorite(self, obj):
        prefetched = getattr(obj, "_current_user_favorites", None)
        if prefetched is not None:
            return prefetched[0] if prefetched else None
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if not user or not user.is_authenticated:
            return None
        return obj.favorites.filter(user=user).first()

    def get_is_favorite(self, obj):
        return self._current_user_favorite(obj) is not None

    def get_favorited_at(self, obj):
        fav = self._current_user_favorite(obj)
        return fav.created_at.isoformat() if fav else None

    def get_attachment_count(self, obj):
        value = getattr(obj, "attachment_count", None)
        if value is None:
            value = obj.attachments.count()
        return int(value or 0)

    def get_created_by_username(self, obj):
        u = obj.created_by
        if not u:
            return None
        full = f"{u.first_name} {u.last_name}".strip()
        return full or u.username

    def get_updated_by_username(self, obj):
        u = obj.updated_by
        if not u:
            return None
        full = f"{u.first_name} {u.last_name}".strip()
        return full or u.username

    def validate(self, attrs):
        # Pagine a modello: si validano i campi e il testo si rigenera da lì.
        inst = self.instance
        kind = attrs.get("kind", getattr(inst, "kind", WikiPageKind.LIBERA))
        if kind != WikiPageKind.LIBERA:
            touched = {"kind", "structure", "summary"} & set(attrs)
            if inst is None or touched:
                structure = clean_structure(kind, attrs.get("structure", getattr(inst, "structure", {}) if inst else {}))
                attrs["structure"] = structure
                summary = attrs.get("summary", getattr(inst, "summary", None))
                attrs["content_markdown"] = build_markdown(kind, summary, structure)
        else:
            if "kind" in attrs:
                attrs["structure"] = {}
            if inst is None and not (attrs.get("content_markdown") or "").strip():
                raise serializers.ValidationError({"content_markdown": "Il testo della pagina è obbligatorio."})
        return attrs

    class Meta:
        model = WikiPage
        fields = [
            "id",
            "kb_code",
            "title",
            "slug",
            "category",
            "category_name",
            "system",
            "system_name",
            "summary",
            "tags",
            "content_markdown",
            "kind",
            "structure",
            "is_published",
            "view_count",
            "average_rating",
            "rating_count",
            "current_user_rating",
            "is_favorite",
            "favorited_at",
            "attachment_count",
            "custom_fields",
            "pdf_template_key",
            "pdf_options",
            "created_by",
            "created_by_username",
            "updated_by_username",
            "created_at",
            "updated_at",
            "deleted_at",
        ]
        read_only_fields = ["kb_code", "view_count", "created_by"]
        extra_kwargs = {"content_markdown": {"required": False, "allow_blank": True}}


class WikiPageViewSet(RestoreActionMixin, SoftDeleteAuditMixin, viewsets.ModelViewSet):
    restore_has_updated_by  = True
    restore_response_204    = False
    restore_use_split       = False
    restore_use_block_check = False
    serializer_class = WikiPageSerializer
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]

    filterset_fields = ["category", "is_published", "slug", "kind", "system"]
    search_fields = ["title", "slug", "summary", "content_markdown"]
    ordering_fields = [
        "title",
        "updated_at",
        "created_at",
        "deleted_at",
        "average_rating",
        "rating_count",
        "view_count",
        "attachment_count",
    ]
    ordering = ["title"]

    def get_queryset(self):
        qs = (
            WikiPage.objects
            .select_related("category", "system", "created_by", "updated_by")
            .annotate(
                average_rating=django_models.Avg("ratings__rating"),
                rating_count=django_models.Count("ratings", distinct=True),
                attachment_count=django_models.Count("attachments", distinct=True),
            )
        )

        user = getattr(self.request, "user", None)
        if user and user.is_authenticated:
            qs = qs.prefetch_related(
                django_models.Prefetch(
                    "ratings",
                    queryset=WikiPageRating.objects.filter(user=user),
                    to_attr="_current_user_ratings",
                ),
                django_models.Prefetch(
                    "favorites",
                    queryset=WikiPageFavorite.objects.filter(user=user),
                    to_attr="_current_user_favorites",
                ),
            )
            # ?favorite=1: solo le pagine con la stella dell'utente corrente.
            if self.request.query_params.get("favorite") in ("1", "true"):
                qs = qs.filter(favorites__user=user)

        return apply_soft_delete_filters(qs, request=self.request, action_name=getattr(self, "action", ""))

    @action(detail=False, methods=["get"], url_path="slug-availability")
    def slug_availability(self, request):
        raw_slug = (request.query_params.get("slug") or "").strip()
        exclude_id_raw = request.query_params.get("exclude_id")
        exclude_id = None
        if exclude_id_raw not in (None, ""):
            try:
                exclude_id = int(exclude_id_raw)
            except (TypeError, ValueError):
                return Response({"detail": "exclude_id non valido."}, status=400)

        if not raw_slug:
            return Response({"detail": "slug obbligatorio."}, status=400)

        available = _slug_is_available(slug=raw_slug, exclude_id=exclude_id)
        suggested = raw_slug if available else _suggest_available_slug(raw_slug, exclude_id=exclude_id)
        return Response({"slug": raw_slug, "available": available, "suggested_slug": suggested})

    @action(detail=True, methods=["get"], url_path="render")
    def render_page(self, request, pk=None):
        """Return rendered (sanitized) HTML for a wiki page's markdown."""

        page = self.get_object()
        html = _markdown_to_html(page.content_markdown or "")
        return Response({"id": page.id, "title": page.title, "slug": page.slug, "html": html})

    @action(detail=True, methods=["get"], url_path="export-pdf")
    def export_pdf(self, request, pk=None):
        """Export the wiki page as a simple PDF (server-side)."""

        page = self.get_object()

        try:
            from reportlab.lib.pagesizes import A4
            from reportlab.lib.units import cm
            from reportlab.pdfgen import canvas
        except Exception as e:
            return Response({"detail": f"PDF export dependency missing: {e}"}, status=501)

        buf = io.BytesIO()
        c = canvas.Canvas(buf, pagesize=A4)
        width, height = A4

        left = 2 * cm
        right = 2 * cm
        top = 2 * cm
        bottom = 2 * cm
        _ = width - left - right  # max_w (kept for clarity)

        # Title
        y = height - top
        c.setFont("Helvetica-Bold", 16)
        c.drawString(left, y, unescape(page.title or "Wiki page"))
        y -= 24

        # Body text
        c.setFont("Helvetica", 10)
        text = _markdown_to_plain_text(page.content_markdown or "")

        def wrap_line(line: str, max_chars: int) -> list[str]:
            if not line:
                return [""]
            out: list[str] = []
            cur = ""
            for word in line.split():
                if len(cur) + (1 if cur else 0) + len(word) <= max_chars:
                    cur = f"{cur} {word}".strip()
                else:
                    out.append(cur)
                    cur = word
            if cur:
                out.append(cur)
            return out

        # Very rough char-based wrap; good enough for readable PDFs
        max_chars = 110
        lines: list[str] = []
        for para in re.split(r"\n\n+", text):
            para = para.strip()
            if not para:
                lines.append("")
                continue
            for ln in para.splitlines():
                lines.extend(wrap_line(ln, max_chars))
            lines.append("")

        line_h = 13
        for ln in lines:
            if y <= bottom:
                c.showPage()
                c.setFont("Helvetica", 10)
                y = height - top
            c.drawString(left, y, ln)
            y -= line_h

        c.save()
        buf.seek(0)

        filename = re.sub(r"[^A-Za-z0-9._-]+", "_", page.slug or f"wiki_{page.id}") + ".pdf"
        resp = HttpResponse(buf.getvalue(), content_type="application/pdf")
        resp["Content-Disposition"] = f'attachment; filename="{filename}"'
        return resp

    def perform_create(self, serializer):
        instance = serializer.save(
            created_by=self.request.user,
            updated_by=self.request.user,
        )
        instance.kb_code = f"KB{instance.pk:07d}"
        instance.save(update_fields=["kb_code"])
        log_event(actor=self.request.user, action="create", instance=instance, request=self.request)
        invalidate_wiki_stats_cache()

    def perform_destroy(self, instance):
        super().perform_destroy(instance)
        invalidate_wiki_stats_cache()

    @action(detail=True, methods=["post"], permission_classes=[CanRestoreModelPermission])
    def restore(self, request, pk=None):
        response = super().restore(request, pk=pk)
        invalidate_wiki_stats_cache()
        return response

    @action(detail=False, methods=["post"], permission_classes=[CanRestoreModelPermission])
    def bulk_restore(self, request):
        response = super().bulk_restore(request)
        invalidate_wiki_stats_cache()
        return response

    @action(detail=True, methods=["post"], url_path="view", permission_classes=[IsAuthenticated, IsInternalOrPortalDedicatedApp])
    def record_view(self, request, pk=None):
        """Incrementa il contatore visualizzazioni e ricorda dove l'utente è arrivato
        («Riprendi da dove eri»: `section` è il titolo della sezione, facoltativo)."""
        page = self.get_object()
        section = request.data.get("section") if isinstance(request.data, dict) else None
        section = section.strip()[:160] if isinstance(section, str) else ""
        if not (isinstance(request.data, dict) and request.data.get("section_only")):
            WikiPage.objects.filter(pk=page.pk).update(view_count=django_models.F("view_count") + 1)
        WikiPageVisit.objects.update_or_create(
            page=page, user=request.user, defaults={"visited_at": timezone.now(), "section": section},
        )
        return Response({"ok": True})

    @action(detail=False, methods=["get"], url_path="recent")
    def recent(self, request):
        """Le ultime pagine aperte dall'utente, con la sezione dove era arrivato."""
        visible = self.get_queryset().values("pk")
        visits = (
            WikiPageVisit.objects.filter(user=request.user, page__in=visible, page__deleted_at__isnull=True)
            .select_related("page", "page__category").order_by("-visited_at")[:5]
        )
        return Response([{
            "id": v.page_id, "title": v.page.title, "kb_code": v.page.kb_code, "kind": v.page.kind,
            "category_name": v.page.category.name if v.page.category else None,
            "section": v.section, "visited_at": v.visited_at.isoformat(),
        } for v in visits])

    @action(detail=False, methods=["get"], url_path="changes")
    def changes(self, request):
        """Cosa è cambiato: ultime modifiche e pagine nuove, dal più recente."""
        visible = self.get_queryset().filter(is_published=True).values("pk")
        revs = (
            WikiPageRevision.objects.filter(page__in=visible)
            .select_related("page", "saved_by").order_by("-saved_at")[:12]
        )
        out = []
        for r in revs:
            # La revisione è la versione PRIMA del salvataggio: chi ha salvato è updated_by della pagina
            # solo per l'ultima; per le altre resta saved_by, che coincide con chi ha avviato la modifica.
            u = r.saved_by
            name = (f"{u.first_name} {u.last_name}".strip() or u.username) if u else None
            out.append({"kind": "update", "page_id": r.page_id, "title": r.page.title, "by": name, "at": r.saved_at.isoformat()})
        news = self.get_queryset().filter(is_published=True).select_related("created_by").order_by("-created_at")[:6]
        for p in news:
            u = p.created_by
            name = (f"{u.first_name} {u.last_name}".strip() or u.username) if u else None
            out.append({"kind": "create", "page_id": p.id, "title": p.title, "by": name, "at": p.created_at.isoformat()})
        out.sort(key=lambda x: x["at"], reverse=True)
        seen, uniq = set(), []
        for x in out:
            key = (x["page_id"], x["kind"], x["at"][:16])
            if key not in seen:
                seen.add(key)
                uniq.append(x)
        return Response(uniq[:8])

    @action(detail=True, methods=["get"], url_path="usage")
    def usage(self, request, pk=None):
        """Dove è usata come procedura: issue chiuse grazie alla pagina e issue aperte (solo quelle visibili)."""
        from issues.models import Issue, IssueStatus
        from issues.visibility import can_see_all_areas, visible_issues_q
        from wiki.models import WikiEntityType, WikiLink

        page = self.get_object()
        ids = WikiLink.objects.filter(page=page, entity_type=WikiEntityType.ISSUE, deleted_at__isnull=True).values("entity_id")
        issues = Issue.objects.filter(pk__in=ids, deleted_at__isnull=True)
        if not can_see_all_areas(request.user):
            issues = issues.filter(visible_issues_q(request.user))
        done = issues.filter(status__in=[IssueStatus.RESOLVED, IssueStatus.CLOSED])
        open_ = issues.exclude(status__in=[IssueStatus.RESOLVED, IssueStatus.CLOSED]).select_related("customer").order_by("-updated_at")[:6]
        last = issues.order_by("-updated_at").values_list("updated_at", flat=True).first()
        return Response({
            "resolved_count": done.count(),
            "last_used_at": last.isoformat() if last else None,
            "open": [{
                "id": i.id, "title": i.title, "status": i.status, "status_label": i.get_status_display(),
                "customer_name": getattr(i.customer, "name", None) if i.customer_id else None,
            } for i in open_],
        })

    @action(
        detail=True, methods=["post", "delete"], url_path="favorite",
        # Personale come il voto (nessun permesso di modello), ma chiusa al Portal:
        # dichiarando permission_classes il default globale non si applica, quindi
        # la barriera WP-03 va ripetuta qui esplicitamente.
        permission_classes=[IsAuthenticated, IsInternalOrPortalDedicatedApp],
    )
    def favorite(self, request, pk=None):
        """POST mette la stella, DELETE la toglie. Entrambe idempotenti."""
        page = self.get_object()
        if request.method == "DELETE":
            WikiPageFavorite.objects.filter(page=page, user=request.user).delete()
            return Response({"is_favorite": False})
        fav, _ = WikiPageFavorite.objects.get_or_create(page=page, user=request.user)
        return Response({"is_favorite": True, "favorited_at": fav.created_at.isoformat()})

    @action(detail=True, methods=["post"], url_path="rate", permission_classes=[IsAuthenticated, IsInternalOrPortalDedicatedApp])
    def rate_page(self, request, pk=None):
        page = self.get_object()
        raw_rating = request.data.get("rating") if isinstance(request.data, dict) else None

        try:
            rating = int(raw_rating)
        except (TypeError, ValueError):
            return Response({"detail": "rating deve essere un intero tra 1 e 5."}, status=400)

        if rating < 1 or rating > 5:
            return Response({"detail": "rating deve essere compreso tra 1 e 5."}, status=400)

        # Usa get_or_create per evitare la race condition check-then-act:
        # due richieste concorrenti dello stesso utente non possono creare
        # due rating distinti grazie all'atomicità della query.
        _, created = WikiPageRating.objects.get_or_create(
            page=page,
            user=request.user,
            defaults={"rating": rating},
        )
        if not created:
            return Response({"detail": "Hai già votato questa pagina."}, status=400)
        log_event(
            actor=request.user,
            action="rate",
            instance=page,
            changes={"rating": rating},
            request=request,
            subject=f"wiki rating page {page.pk}: {rating}",
        )

        refreshed = self.get_queryset().get(pk=page.pk)
        return Response(self.get_serializer(refreshed).data, status=201)

    def perform_update(self, serializer):
        instance = serializer.instance
        # Snapshot della versione corrente PRIMA di sovrascrivere.
        # Lockiamo la riga della pagina per serializzare gli update concorrenti:
        # se non esistono ancora revisioni, il lock sulla pagina evita comunque
        # che due thread calcolino entrambi revision_number=1.
        from django.db import transaction
        with transaction.atomic():
            WikiPage.objects.select_for_update().filter(pk=instance.pk).get()
            last_rev = (
                WikiPageRevision.objects
                .filter(page=instance)
                .order_by("-revision_number")
                .first()
            )
            next_num = (last_rev.revision_number + 1) if last_rev else 1
            WikiPageRevision.objects.create(
                page=instance,
                revision_number=next_num,
                title=instance.title,
                summary=instance.summary,
                tags=instance.tags,
                content_markdown=instance.content_markdown or "",
                kind=instance.kind,
                structure=instance.structure or {},
                saved_by=self.request.user,
            )
            updated = serializer.save(updated_by=self.request.user)
        log_event(actor=self.request.user, action="update", instance=updated, request=self.request)
        invalidate_wiki_stats_cache()
