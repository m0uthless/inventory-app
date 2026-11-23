"""Impostazioni di Archie (spec 2026-11-20).

Registro tipizzato delle impostazioni applicative, salvate come righe chiave/valore
in `core.AppSetting`. Una riga mancante o nel cestino vale il predefinito.
Le modifica il superuser o chi ha `core.manage_app_settings` (vedi app_settings_api).
"""
from __future__ import annotations

import re
from dataclasses import dataclass

from core.models import AppSetting

MANAGE_PERM = "core.manage_app_settings"

_EMAIL_RE = re.compile(r"^[^\s@;,]+@[^\s@;,]+\.[^\s@;,]+$")


@dataclass(frozen=True)
class SettingDef:
    key: str
    section: str
    label: str
    kind: str  # "emails" | "int" | "lines" (per «lines» max = numero massimo di voci)
    default: str | int
    min: int | None = None
    max: int | None = None
    unit: str = ""
    help: str = ""


SECTIONS = {
    "general": "Anagrafiche", "contracts": "Contratti", "maintenance": "Manutenzione",
    "issues": "Issue", "notifications": "Notifiche", "area_tasks": "Task di area", "uploads": "Allegati",
}

# Note di sezione mostrate sotto il titolo nella pagina Impostazioni.
SECTION_HELP = {
    "uploads": "Dimensione massima di un file caricato, per tipo. Il tetto è 25 MB per tutti: è il limite del server.",
}

# Tetto dei limiti degli allegati: `client_max_body_size 25m` di nginx/backend.conf.
UPLOAD_CAP_MB = 25
UPLOAD_KINDS = ("issue", "contract", "po", "expense", "feedback")

LINE_MAX_LEN = 64

SETTINGS: dict[str, SettingDef] = {
    d.key: d for d in (
        SettingDef("general.vendors", "general", "Vendor", "lines", "Biotron\nPhilips\nMedical Imaging", None, 50),
        SettingDef("contracts.reminder_emails", "contracts", "Indirizzi dell'ufficio", "emails", ""),
        SettingDef("contracts.reminder_default_days", "contracts", "Avviso predefinito per i nuovi contratti", "int", 90, 1, 365),
        SettingDef("contracts.reminder_every_days", "contracts", "Ripeti il promemoria ogni", "int", 10, 1, 60),
        SettingDef("maintenance.office_emails", "maintenance", "Indirizzi dell'ufficio", "emails", ""),
        # Spec 2026-11-23: valori prima fissi nel codice (i predefiniti sono quelli di prima).
        SettingDef("maintenance.office_window_days", "maintenance", "Finestra dell'email all'ufficio", "int", 30, 1, 365, "giorni",
                   "Quanti giorni avanti guarda l'email del riepilogo giornaliero (le scadute ci sono sempre)."),
        SettingDef("maintenance.notify_window_days", "maintenance", "Notifiche «in scadenza»", "int", 30, 1, 365, "giorni",
                   "Una manutenzione compare nelle notifiche quando mancano al massimo questi giorni."),
        SettingDef("maintenance.default_alert_days", "maintenance", "Avviso predefinito per i piani nuovi", "int", 14, 0, 365, "giorni",
                   "Proposto nel modulo «Nuovo piano»; ogni piano può averne uno suo."),
        SettingDef("maintenance.report_next_biotron", "maintenance", "Prossimo numero rapportino Biotron", "int", 1, 1, 9_999_999, "",
                   "Numero del prossimo rapportino firmato di Biotron S.p.A.; non può essere minore dell'ultimo già usato."),
        SettingDef("maintenance.report_next_medical_imaging", "maintenance", "Prossimo numero rapportino Medical Imaging", "int", 1, 1, 9_999_999, "",
                   "Numero del prossimo rapportino firmato di Medical Imaging srl; non può essere minore dell'ultimo già usato."),
        SettingDef("issues.autoclose_days", "issues", "Chiusura automatica delle risolte dopo", "int", 2, 1, 30, "giorni",
                   "Le issue risolte passano a «Chiusa» dopo questi giorni dalla risoluzione."),
        SettingDef("issues.waiting_reasons", "issues", "Motivi dell'attesa", "lines", "Philips\nElco\nCliente\nExprivia\nAltro", None, 20, "",
                   "Una voce per riga. Valgono per issue e task di area; un motivo tolto resta dove è già usato."),
        SettingDef("contracts.expiring_days", "contracts", "Contratti «in scadenza»", "int", 60, 1, 365, "giorni",
                   "Nel cliente e negli indicatori un contratto è «in scadenza» quando mancano al massimo questi giorni."),
        SettingDef("notifications.digest_hour", "notifications", "Ora dei riepiloghi giornalieri", "int", 8, 0, 23, "ora",
                   "Ora (locale) del riepilogo delle scadenze, dell'email della Manutenzione e dei promemoria dei contratti."),
        SettingDef("notifications.deadline_days", "notifications", "Anticipo del riepilogo delle scadenze", "int", 3, 1, 30, "giorni",
                   "Il riepilogo giornaliero elenca le scadenze dei prossimi giorni."),
        SettingDef("area_tasks.hide_completed_days", "area_tasks", "Nascondi i completati dopo", "int", 3, 0, 60, "giorni",
                   "I task completati restano nell'elenco per questi giorni, poi si vedono solo coi filtri."),
        SettingDef("uploads.issue_max_mb", "uploads", "Issue", "int", 25, 1, UPLOAD_CAP_MB, "MB"),
        SettingDef("uploads.contract_max_mb", "uploads", "Contratti", "int", 15, 1, UPLOAD_CAP_MB, "MB"),
        SettingDef("uploads.po_max_mb", "uploads", "Purchase Order", "int", 15, 1, UPLOAD_CAP_MB, "MB"),
        SettingDef("uploads.expense_max_mb", "uploads", "Scontrini dei rimborsi", "int", 15, 1, UPLOAD_CAP_MB, "MB"),
        SettingDef("uploads.feedback_max_mb", "uploads", "Screenshot di Bug e feature", "int", 10, 1, UPLOAD_CAP_MB, "MB"),
    )
}


class SettingError(ValueError):
    pass


def parse_emails(raw: str) -> tuple[list[str], list[str]]:
    """(validi normalizzati e senza doppioni, non validi) da una lista separata da «;»."""
    valid: list[str] = []
    invalid: list[str] = []
    for part in (raw or "").split(";"):
        e = part.strip()
        if not e:
            continue
        if _EMAIL_RE.match(e):
            e = e.lower()
            if e not in valid:
                valid.append(e)
        else:
            invalid.append(e)
    return valid, invalid


def parse_lines(raw: str) -> list[str]:
    """Una voce per riga: spazi tolti, righe vuote e doppioni (senza distinguere maiuscole) scartati."""
    out: list[str] = []
    seen: set[str] = set()
    for line in (raw or "").splitlines():
        v = line.strip()
        if v and v.casefold() not in seen:
            seen.add(v.casefold())
            out.append(v)
    return out


def _coerce(d: SettingDef, raw, strict: bool = True):
    """Valore validato da salvare (stringa) e valore tipizzato; SettingError se non valido."""
    if d.kind == "lines":
        items = parse_lines("\n".join(raw) if isinstance(raw, list) else str(raw if raw is not None else ""))
        if not items:
            raise SettingError("Serve almeno una voce.")
        if any(len(v) > LINE_MAX_LEN for v in items):
            raise SettingError(f"Ogni voce al massimo {LINE_MAX_LEN} caratteri.")
        if d.max is not None and len(items) > d.max:
            raise SettingError(f"Al massimo {d.max} voci.")
        if d.key == "issues.waiting_reasons":
            _check_reason_keys(items)
        return "\n".join(items), items
    if d.kind == "emails":
        valid, invalid = parse_emails(str(raw if raw is not None else ""))
        if invalid:
            raise SettingError(f"Indirizzi non validi: {', '.join(invalid)}")
        text = "; ".join(valid)
        return text, text
    try:
        n = int(str(raw).strip())
    except (TypeError, ValueError):
        raise SettingError("Serve un numero intero.") from None
    if (d.min is not None and n < d.min) or (d.max is not None and n > d.max):
        raise SettingError(f"Serve un numero tra {d.min} e {d.max}.")
    if strict and d.key.startswith("maintenance.report_next_") and n != get_setting(d.key):
        # Un valore già salvato resta valido anche dopo l'uso: il controllo vale solo per i cambi.
        from maintenance.reports import last_number

        last = last_number(d.key.removeprefix("maintenance.report_next_"))
        if n <= last:
            raise SettingError(f"Deve essere maggiore dell'ultimo numero usato ({last})")
    return str(n), n


def _default(d: SettingDef):
    return parse_lines(str(d.default)) if d.kind == "lines" else d.default


def _typed(d: SettingDef, stored: str | None):
    if stored is None:
        return _default(d)
    try:
        return _coerce(d, stored, strict=False)[1]
    except SettingError:
        return _default(d)


def get_setting(key: str):
    d = SETTINGS[key]
    row = AppSetting.objects.filter(key=key, deleted_at__isnull=True).values_list("value", flat=True).first()
    return _typed(d, row)


def int_setting(key: str) -> int:
    """Valore intero di un'impostazione «int» (predefinito se la riga manca o non è valida)."""
    return int(get_setting(key))


def _reason_key(label: str) -> str:
    return " ".join(label.split()).casefold()


def waiting_reasons() -> list[tuple[str, str]]:
    """Motivi dell'attesa (Impostazioni › Issue): (chiave salvata su issue e task, etichetta)."""
    return [(_reason_key(v), v) for v in get_setting("issues.waiting_reasons")]


def waiting_reason_label(key: str) -> str:
    """Etichetta di un motivo: dall'elenco, o dalla chiave se il motivo è stato tolto."""
    if not key:
        return ""
    for k, label in waiting_reasons():
        if k == key:
            return label
    return key[:1].upper() + key[1:]


REASON_KEY_MAX = 64  # = max_length di waiting_reason su Issue e AreaTask


def _check_reason_keys(items: list[str]) -> None:
    """Le voci dei motivi devono dare chiavi diverse e non più lunghe del campo (es. «ß» → «ss»)."""
    seen: dict[str, str] = {}
    for v in items:
        k = _reason_key(v)
        if len(k) > REASON_KEY_MAX:
            raise SettingError(f"«{v}» è troppo lungo come motivo (al massimo {REASON_KEY_MAX} caratteri).")
        if k in seen:
            raise SettingError(f"«{seen[k]}» e «{v}» sono lo stesso motivo.")
        seen[k] = v


def normalize_waiting_reason(value: str, current: str = "") -> str:
    """Chiave del motivo da salvare: accetta la chiave o il nome (maiuscole e spazi non contano).
    Un motivo nuovo dev'essere nell'elenco; quello già salvato resta valido anche se tolto."""
    from rest_framework import serializers

    if not value or value == current:
        return value
    key = _reason_key(value)
    if key == current:
        return current
    if key not in {k for k, _ in waiting_reasons()}:
        raise serializers.ValidationError({"waiting_reason": "Motivo non presente nell'elenco delle Impostazioni di Archie."})
    return key


def check_waiting_reason(value: str, current: str = "") -> None:
    """Come `normalize_waiting_reason` ma senza restituire la chiave."""
    normalize_waiting_reason(value, current)


def reason_labels(context: dict | None = None) -> dict[str, str]:
    """Chiave → etichetta dei motivi, letta una volta per richiesta (cache nel context del serializer)."""
    if context is None:
        return dict(waiting_reasons())
    if "_waiting_reason_labels" not in context:
        context["_waiting_reason_labels"] = dict(waiting_reasons())
    return context["_waiting_reason_labels"]


def label_for_reason(key: str, labels: dict[str, str]) -> str:
    if not key:
        return ""
    return labels.get(key) or key[:1].upper() + key[1:]


def upload_max_bytes(kind: str) -> int:
    """Dimensione massima di un allegato per tipo (Impostazioni › Allegati)."""
    return int_setting(f"uploads.{kind}_max_mb") * 1024 * 1024


def office_emails() -> list[str]:
    return parse_emails(get_setting("contracts.reminder_emails"))[0]


def vendor_list() -> list[str]:
    """Elenco «Vendor» (Impostazioni › Anagrafiche): Società dei contratti, poi inventari e device."""
    return list(get_setting("general.vendors"))


def maintenance_office_emails() -> list[str]:
    """Destinatari del riepilogo della Manutenzione (scadute e in scadenza)."""
    return parse_emails(get_setting("maintenance.office_emails"))[0]


def all_settings() -> dict:
    """Le impostazioni del registro, per sezione (forma della GET)."""
    rows = dict(AppSetting.objects.filter(key__in=SETTINGS, deleted_at__isnull=True).values_list("key", "value"))
    sections = []
    for sec_key, sec_label in SECTIONS.items():
        items = [
            {"key": d.key, "label": d.label, "kind": d.kind, "value": _typed(d, rows.get(d.key)),
             "default": _default(d),
             "min": d.min, "max": d.max, "unit": d.unit, "help": d.help}
            for d in SETTINGS.values() if d.section == sec_key
        ]
        sections.append({"key": sec_key, "label": sec_label, "help": SECTION_HELP.get(sec_key, ""), "settings": items})
    return {"sections": sections}


def set_settings(values: dict, actor=None, request=None) -> None:
    """Valida tutte le chiavi, poi salva quelle cambiate (tutto o niente) e le registra nell'Audit.
    Solleva SettingError con un dizionario {chiave: messaggio} negli args[0]."""
    from audit.utils import log_event

    errors: dict[str, str] = {}
    clean: dict[str, tuple[str, object]] = {}
    for key, raw in (values or {}).items():
        d = SETTINGS.get(key)
        if d is None:
            errors[key] = "Impostazione sconosciuta."
            continue
        try:
            clean[key] = _coerce(d, raw)
        except SettingError as e:
            errors[key] = str(e)
    if errors:
        raise SettingError(errors)
    for key, (text, typed) in clean.items():
        before = get_setting(key)
        if before == typed:
            continue
        row, _ = AppSetting.objects.update_or_create(key=key, defaults={"value": text, "deleted_at": None})
        log_event(actor=actor, action="update", instance=row, changes={key: {"from": before, "to": typed}}, request=request)
