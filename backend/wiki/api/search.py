"""wiki/api/search.py — ricerca della Wiki (pagine, sezioni, query) e «Salute della Wiki».

La ricerca trova anche dentro le sezioni delle pagine (i titoli ``##`` del testo) e nel
testo delle query, così la prima risposta può essere direttamente la sezione giusta.
È per parole (tutte devono comparire); la ricerca per significato è rimandata.
"""
from __future__ import annotations

import re
from datetime import timedelta

from django.db.models import Avg, Count, Q
from django.db.models.functions import Lower
from django.utils import timezone
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from portal.permissions import IsInternalOrPortalDedicatedApp
from wiki.api.helpers import _markdown_to_plain_text
from wiki.models import WikiPage, WikiQuery, WikiSearchLog

_HEADING = re.compile(r"^#{2,3}\s+(.+?)\s*$", re.M)
_HTML_HEADING = re.compile(r"<h[23][^>]*>(.*?)</h[23]>", re.I | re.S)
_TAG = re.compile(r"<[^>]+>")


class CanViewWiki(BasePermission):
    message = "Non puoi vedere la Wiki."

    def has_permission(self, request, view):
        return bool(request.user and request.user.has_perm("wiki.view_wikipage"))


def _words(q: str) -> list[str]:
    return [w for w in re.split(r"\s+", q.lower().strip()) if len(w) >= 2][:8]


def _has_all(text: str, words: list[str]) -> bool:
    low = text.lower()
    return all(w in low for w in words)


def _snippet(text: str, words: list[str], width: int = 180) -> str:
    low = text.lower()
    pos = min((low.find(w) for w in words if low.find(w) >= 0), default=0)
    start = max(0, pos - width // 3)
    out = text[start:start + width].strip()
    return ("…" if start > 0 else "") + out + ("…" if start + width < len(text) else "")


def _plain(md: str) -> str:
    """Testo della sezione per cercare e mostrare: tiene anche i blocchi di codice."""
    md = re.sub(r"^\s*(```|~~~).*$", "", md, flags=re.M)
    md = re.sub(r"^\s*[-*+]\s+\[[ xX]\]\s+", "", md, flags=re.M)
    md = re.sub(r"(\*\*|__|`|~~)", "", md)
    md = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", md)
    return re.sub(r"\s+", " ", md).strip()


def _sections(page: WikiPage) -> list[tuple[str, str]]:
    """(titolo, testo) delle sezioni della pagina, da Markdown o da HTML (pagine libere di Quill)."""
    content = page.content_markdown or ""
    if "<h2" in content or "<h3" in content:
        pieces = _HTML_HEADING.split(content)
        out = []
        for i in range(1, len(pieces) - 1, 2):
            title = _TAG.sub("", pieces[i]).strip()
            body = re.sub(r"\s+", " ", _TAG.sub(" ", pieces[i + 1])).strip()
            out.append((title, body))
        return out
    pieces = _HEADING.split(content)
    out = []
    for i in range(1, len(pieces) - 1, 2):
        out.append((pieces[i].strip(), _plain(pieces[i + 1])))
    return out


class WikiSearchView(APIView):
    """GET /api/wiki-search/?q=…&log=1 → sezioni, pagine e query che contengono tutte le parole."""

    permission_classes = [IsAuthenticated, IsInternalOrPortalDedicatedApp, CanViewWiki]

    def get(self, request):
        q = (request.query_params.get("q") or "").strip()[:200]
        words = _words(q)
        if not words:
            return Response({"q": q, "sections": [], "pages": [], "queries": [], "total": 0})

        pages_q = Q()
        for w in words:
            pages_q &= (
                Q(title__icontains=w) | Q(summary__icontains=w) | Q(content_markdown__icontains=w)
                | Q(tags__contains=[w]) | Q(kb_code__icontains=w)
            )
        pages = list(
            WikiPage.objects.filter(deleted_at__isnull=True, is_published=True).filter(pages_q)
            .select_related("category").order_by("-view_count")[:40]
        )
        # Prima chi ha le parole nel titolo, poi le più lette.
        pages.sort(key=lambda p: (not _has_all(p.title, words), -(p.view_count or 0)))

        sections = []
        for p in pages:
            for title, body in _sections(p):
                if _has_all(f"{title} {body}", words):
                    sections.append({
                        "page_id": p.id, "page_title": p.title, "kb_code": p.kb_code, "kind": p.kind,
                        "section": title, "snippet": _snippet(body, words),
                    })
        sections = sections[:3]

        queries_q = Q()
        for w in words:
            queries_q &= Q(title__icontains=w) | Q(description__icontains=w) | Q(body__icontains=w)
        queries = list(
            WikiQuery.objects.filter(deleted_at__isnull=True).filter(queries_q)
            .select_related("language").order_by("-use_count")[:6]
        ) if request.user.has_perm("wiki.view_wikiquery") else []

        out_pages = [{
            "id": p.id, "title": p.title, "kb_code": p.kb_code, "kind": p.kind, "view_count": p.view_count,
            "category_name": p.category.name if p.category else None, "updated_at": p.updated_at.isoformat(),
            "snippet": _snippet(p.summary or _markdown_to_plain_text(p.content_markdown or ""), words),
        } for p in pages[:10]]
        out_queries = [{
            "id": x.id, "title": x.title, "body": x.body, "use_count": x.use_count,
            "language_label": x.language.label if x.language else None,
            "language_key": x.language.key if x.language else None,
        } for x in queries]
        total = len(out_pages) + len(out_queries)
        if request.query_params.get("log") in ("1", "true") and len(q) >= 3:
            WikiSearchLog.objects.create(user=request.user, query=q.lower(), results=total)
        return Response({"q": q, "sections": sections, "pages": out_pages, "queries": out_queries, "total": total})


class WikiHealthView(APIView):
    """GET /api/wiki-health/ → «Salute della Wiki»: cosa manca e cosa invecchia."""

    permission_classes = [IsAuthenticated, IsInternalOrPortalDedicatedApp, CanViewWiki]

    def get(self, request):
        now = timezone.now()
        month = now - timedelta(days=30)
        year = now - timedelta(days=365)
        pages = WikiPage.objects.filter(deleted_at__isnull=True)
        logs = WikiSearchLog.objects.filter(created_at__gte=month)
        total_logs = logs.count()
        found = logs.filter(results__gt=0).count()

        misses = (
            logs.filter(results=0).annotate(q=Lower("query")).values("q")
            .annotate(n=Count("id")).order_by("-n", "q")[:8]
        )
        stale = list(pages.filter(is_published=True, updated_at__lt=year).order_by("updated_at")[:6])
        low = list(
            pages.filter(is_published=True).annotate(avg=Avg("ratings__rating"), votes=Count("ratings"))
            .filter(votes__gte=3, avg__lt=3).order_by("avg")[:6]
        )
        top = list(pages.filter(is_published=True).order_by("-view_count")[:5])

        def months(d):
            return max(1, round((now - d).days / 30))

        review = [{"id": p.id, "title": p.title, "kb_code": p.kb_code, "reason": "stale", "months": months(p.updated_at), "view_count": p.view_count} for p in stale]
        review += [{"id": p.id, "title": p.title, "kb_code": p.kb_code, "reason": "low_rating", "rating": round(float(p.avg), 1), "votes": p.votes} for p in low]
        return Response({
            "published": pages.filter(is_published=True).count(),
            "drafts": pages.filter(is_published=False).count(),
            "searches": total_logs,
            "found_rate": round(found * 100 / total_logs) if total_logs else None,
            "to_review": pages.filter(is_published=True, updated_at__lt=year).count(),
            "misses": [{"query": m["q"], "count": m["n"]} for m in misses],
            "review": review,
            "top": [{"id": p.id, "title": p.title, "kb_code": p.kb_code, "view_count": p.view_count} for p in top],
        })
