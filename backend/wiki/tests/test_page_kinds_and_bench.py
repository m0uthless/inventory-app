"""Wiki nuova (anteprima design-previews/wiki-nuova/a-banco.html):
pagine a modello, «Riprendi da dove eri», ricerca nelle sezioni, cosa è cambiato,
uso nelle issue e «Salute della Wiki».
"""
from __future__ import annotations

import uuid

import pytest
from rest_framework.test import APIClient

from core.testing import make_archie_user
from wiki.models import WikiPage, WikiPageRevision, WikiPageVisit, WikiSearchLog
from wiki.procedure import procedure_steps

pytestmark = pytest.mark.django_db


def _su():
    u = make_archie_user(username=f"wk_{uuid.uuid4().hex[:6]}", password="pw")
    u.is_staff = u.is_superuser = True
    u.save(update_fields=["is_staff", "is_superuser"])
    return u


def _client(u):
    c = APIClient()
    c.force_authenticate(user=u)
    return c


ERR = {
    "title": "Errore DICOM send dalla modalità",
    "slug": "errore-dicom-send",
    "kind": "errore",
    "summary": "Gli studi non arrivano al PACS.",
    "structure": {
        "error_message": "Association rejected: calling AE not recognized",
        "cause": "Il nodo non esiste sul PACS.",
        "warning": "Non riavviare in orario di refertazione.",
        "steps": ["Annota AE title, IP e porta.", "Fai un echo DICOM.", "  "],
        "commands": [{"label": "Echo", "lang": "bash", "body": "echoscu -aec CT 10.0.0.1 104"}],
        "query_ids": [],
    },
}


def test_errore_noto_genera_il_testo_e_i_passi_della_procedura():
    c = _client(_su())
    r = c.post("/api/wiki-pages/", ERR, format="json")
    assert r.status_code == 201, r.data
    page = WikiPage.objects.get(pk=r.data["id"])
    assert page.kind == "errore"
    assert page.structure["steps"] == ["Annota AE title, IP e porta.", "Fai un echo DICOM."]  # vuoti tolti
    md = page.content_markdown
    assert "## Messaggio di errore" in md and "Association rejected" in md
    assert "## Come si risolve" in md and "```bash" in md
    # La Procedura nelle issue legge gli stessi passi.
    assert procedure_steps(md) == ["Annota AE title, IP e porta.", "Fai un echo DICOM."]


def test_modifica_dei_campi_rigenera_il_testo_e_la_revisione_ricorda_il_modello():
    c = _client(_su())
    pid = c.post("/api/wiki-pages/", ERR, format="json").data["id"]
    s = dict(ERR["structure"], steps=["Solo un passo."])
    r = c.patch(f"/api/wiki-pages/{pid}/", {"structure": s}, format="json")
    assert r.status_code == 200, r.data
    page = WikiPage.objects.get(pk=pid)
    assert procedure_steps(page.content_markdown) == ["Solo un passo."]
    rev = WikiPageRevision.objects.get(page=page)
    assert rev.kind == "errore" and len(rev.structure["steps"]) == 2


def test_pagina_libera_richiede_il_testo_e_non_ha_struttura():
    c = _client(_su())
    r = c.post("/api/wiki-pages/", {"title": "Libera", "slug": "libera-x"}, format="json")
    assert r.status_code == 400
    r = c.post("/api/wiki-pages/", {"title": "Libera", "slug": "libera-y", "content_markdown": "<p>ok</p>", "structure": {"steps": ["x"]}}, format="json")
    assert r.status_code == 201
    assert WikiPage.objects.get(pk=r.data["id"]).structure in ({}, None) or r.data["kind"] == "libera"


def test_struttura_non_valida_rifiutata():
    c = _client(_su())
    bad = dict(ERR, slug="bad-1", structure={"steps": "non una lista"})
    assert c.post("/api/wiki-pages/", bad, format="json").status_code == 400
    bad = dict(ERR, slug="bad-2", structure={"commands": [{"body": "x" * 5000}]})
    assert c.post("/api/wiki-pages/", bad, format="json").status_code == 400


def test_riprendi_da_dove_eri():
    u = _su()
    c = _client(u)
    pid = c.post("/api/wiki-pages/", ERR, format="json").data["id"]
    assert c.post(f"/api/wiki-pages/{pid}/view/", {"section": "Come si risolve"}, format="json").status_code == 200
    v = WikiPageVisit.objects.get(page_id=pid, user=u)
    assert v.section == "Come si risolve"
    recent = c.get("/api/wiki-pages/recent/").data
    assert recent[0]["id"] == pid and recent[0]["section"] == "Come si risolve"
    assert WikiPage.objects.get(pk=pid).view_count == 1
    c.post(f"/api/wiki-pages/{pid}/view/", {"section": "Comandi", "section_only": True}, format="json")
    assert WikiPage.objects.get(pk=pid).view_count == 1


def test_ricerca_trova_la_sezione_e_registra_le_ricerche():
    c = _client(_su())
    c.post("/api/wiki-pages/", ERR, format="json")
    r = c.get("/api/wiki-search/", {"q": "association rejected", "log": "1"})
    assert r.status_code == 200
    assert r.data["sections"][0]["section"] == "Messaggio di errore"
    assert r.data["pages"][0]["title"] == ERR["title"]
    c.get("/api/wiki-search/", {"q": "router lugo", "log": "1"})
    assert WikiSearchLog.objects.filter(query="router lugo", results=0).exists()
    health = c.get("/api/wiki-health/").data
    assert health["misses"][0]["query"] == "router lugo"
    assert health["found_rate"] == 50


def test_ricerca_senza_permesso_wiki_e_chiusa():
    u = make_archie_user(username=f"nw_{uuid.uuid4().hex[:6]}", password="pw")
    r = _client(u).get("/api/wiki-search/", {"q": "dicom"})
    assert r.status_code == 403


def test_cosa_e_cambiato_e_uso_nelle_issue():
    c = _client(_su())
    pid = c.post("/api/wiki-pages/", ERR, format="json").data["id"]
    c.patch(f"/api/wiki-pages/{pid}/", {"summary": "Nuovo riassunto"}, format="json")
    changes = c.get("/api/wiki-pages/changes/").data
    assert {x["kind"] for x in changes} >= {"create", "update"}
    usage = c.get(f"/api/wiki-pages/{pid}/usage/").data
    assert usage["resolved_count"] == 0 and usage["open"] == []


def test_sistemi_si_leggono_con_la_wiki_e_si_gestiscono_come_le_cartelle():
    from django.contrib.auth.models import Permission

    su = _client(_su())
    sid = su.post("/api/wiki-systems/", {"name": "IntelliSpace PACS 4.4", "description": "Philips"}, format="json").data["id"]
    pid = su.post("/api/wiki-pages/", dict(ERR, system=sid), format="json").data["id"]
    assert su.get(f"/api/wiki-pages/{pid}/").data["system_name"] == "IntelliSpace PACS 4.4"

    reader = make_archie_user(username=f"rd_{uuid.uuid4().hex[:6]}", password="pw")
    reader.user_permissions.add(Permission.objects.get(codename="view_wikipage"))
    rc = _client(reader)
    assert rc.get("/api/wiki-systems/").status_code == 200
    assert rc.post("/api/wiki-systems/", {"name": "RIS"}, format="json").status_code == 403

    # Eliminando il sistema la pagina resta, senza sistema.
    assert su.delete(f"/api/wiki-systems/{sid}/").status_code in (200, 204)
    assert WikiPage.objects.get(pk=pid).system_id is None
