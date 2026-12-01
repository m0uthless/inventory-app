"""Pagine a modello: campi del modello → testo della pagina.

Il testo generato è Markdown e segue le convenzioni che il resto di Archie già
legge: i passi come lista di attività (``- [ ] passo``) per la Procedura nelle
issue (wiki.procedure), i comandi come blocchi di codice, le sezioni come titoli
``##`` per l'indice della pagina e la ricerca.
"""
from __future__ import annotations

from rest_framework import serializers

# Stessi valori di wiki.models.WikiPageKind (stringhe per i controlli di tipo).

ERRORE = "errore"
PROCEDURA = "procedura"
CHECKLIST = "checklist"
LIBERA = "libera"

MAX_TEXT = 4000
MAX_LINE = 600
MAX_STEPS = 40
MAX_COMMANDS = 20
MAX_QUERIES = 10
LANGS = {"bash", "powershell", "sql", "text"}

STEPS_TITLE: dict[str, str] = {
    ERRORE: "Come si risolve",
    PROCEDURA: "Procedura",
    CHECKLIST: "Controlli",
}


def _text(v: object, limit: int = MAX_TEXT) -> str:
    if v is None:
        return ""
    if not isinstance(v, str):
        raise serializers.ValidationError("I campi del modello sono testi.")
    v = v.strip()
    if len(v) > limit:
        raise serializers.ValidationError(f"Testo troppo lungo (massimo {limit} caratteri).")
    return v


def clean_structure(kind: str, raw: object) -> dict:
    """Valida e normalizza i campi del modello; per la pagina libera non c'è struttura."""
    if kind == LIBERA:
        return {}
    if raw in (None, ""):
        raw = {}
    if not isinstance(raw, dict):
        raise serializers.ValidationError({"structure": "Struttura non valida."})
    out: dict = {
        "warning": _text(raw.get("warning"), MAX_LINE),
        "notes": _text(raw.get("notes")),
    }
    if kind == ERRORE:
        out["error_message"] = _text(raw.get("error_message"), MAX_LINE)
        out["cause"] = _text(raw.get("cause"))
    if kind == PROCEDURA:
        out["prereq"] = _text(raw.get("prereq"))
    steps = raw.get("steps") or []
    if not isinstance(steps, list) or len(steps) > MAX_STEPS:
        raise serializers.ValidationError({"structure": f"Al massimo {MAX_STEPS} passi."})
    out["steps"] = [s for s in (_text(x, MAX_LINE) for x in steps) if s]
    commands = raw.get("commands") or []
    if not isinstance(commands, list) or len(commands) > MAX_COMMANDS:
        raise serializers.ValidationError({"structure": f"Al massimo {MAX_COMMANDS} comandi."})
    out["commands"] = []
    for c in commands:
        if not isinstance(c, dict):
            raise serializers.ValidationError({"structure": "Comando non valido."})
        body = _text(c.get("body"))
        if not body:
            continue
        lang = c.get("lang") if c.get("lang") in LANGS else "text"
        out["commands"].append({"label": _text(c.get("label"), 160), "lang": lang, "body": body})
    qids = raw.get("query_ids") or []
    if not isinstance(qids, list) or len(qids) > MAX_QUERIES or not all(isinstance(q, int) for q in qids):
        raise serializers.ValidationError({"structure": "Query collegate non valide."})
    out["query_ids"] = list(dict.fromkeys(qids))
    return out


def build_markdown(kind: str, summary: str | None, s: dict) -> str:
    """Testo della pagina a partire dai campi (stesso risultato a ogni salvataggio)."""
    parts: list[str] = []
    if summary:
        parts.append(summary.strip())
    if s.get("warning"):
        parts.append(f"> **Prima di tutto** — {s['warning']}")
    if kind == ERRORE and s.get("error_message"):
        parts.append(f"## Messaggio di errore\n\n```\n{s['error_message']}\n```")
    if kind == ERRORE and s.get("cause"):
        parts.append(f"## Perché succede\n\n{s['cause']}")
    if kind == PROCEDURA and s.get("prereq"):
        parts.append(f"## Prima di iniziare\n\n{s['prereq']}")
    if s.get("steps"):
        lines = "\n".join(f"- [ ] {x}" for x in s["steps"])
        parts.append(f"## {STEPS_TITLE.get(kind, 'Passi')}\n\n{lines}")
    if s.get("commands"):
        blocks = []
        for c in s["commands"]:
            head = f"**{c['label']}**\n\n" if c.get("label") else ""
            blocks.append(f"{head}```{c['lang'] if c['lang'] != 'text' else ''}\n{c['body']}\n```")
        parts.append("## Comandi\n\n" + "\n\n".join(blocks))
    if s.get("notes"):
        parts.append(f"## Note\n\n{s['notes']}")
    return "\n\n".join(parts) + "\n"
