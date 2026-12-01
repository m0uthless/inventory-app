# Più impostazioni di Archie — piano di lavoro

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 14 voci nuove in «Impostazioni di Archie» usate dal codice al posto dei valori fissi, e la tariffa €/km nella finestra Utente.

**Architecture:** nuove `SettingDef` nel registro `core/app_settings.py` (con `unit` e `help`), helper tipizzati letti dai punti d'uso; endpoint pubblico per i valori che servono a tutti gli utenti (motivi dell'attesa, avviso predefinito, limiti degli allegati); pagina Impostazioni con un rendering generico per le sezioni nuove.

**Tech Stack:** Django 5 + DRF (pytest su SQLite), React 19 + TS + MUI v7, vitest.

**Spec:** `docs/superpowers/specs/2026-11-23-more-app-settings-design.md`

## Global Constraints

- Chiavi, etichette, predefiniti e limiti esattamente come nella spec; sezioni nuove: `issues` «Issue», `notifications` «Notifiche», `area_tasks` «Task di area», `uploads` «Allegati».
- Allegati: tetto 25 MB (= `client_max_body_size 25m` di `nginx/backend.conf`).
- Motivi dell'attesa: chiave = nome in minuscolo; un motivo fuori elenco resta dove c'è ma non si sceglie più.
- I valori di oggi restano i predefiniti: senza toccare le Impostazioni nulla cambia.
- Test backend: `docker compose -f docker-compose.yml -f docker-compose.dev.yml run --rm --no-deps -v ./backend:/app --entrypoint "" backend pytest <path> -q` (**`PYTEST`**).
- Commit su `develop` con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Impostazione salvata con valore fuori limite nel DB (riga vecchia) → si usa il predefinito, nessun errore (già così in `_typed`; test in Task 1).
2. Issue già «In attesa» con un motivo tolto dall'elenco: PATCH di un altro campo (es. titolo) non deve fallire. Test in Task 3.
3. Limite allegati abbassato a 1 MB: file da 2 MB → 400 con messaggio che dice il limite. Test in Task 2.
4. Ora dei riepiloghi cambiata a 9: alle 8 non parte, alle 9 sì. Test in Task 2.
5. Tariffa €/km negativa o con più di 3 decimali → 400. Test in Task 4.

---

### Task 1: Registro e endpoint pubblico

**Files:** Modify `backend/core/app_settings.py`, `backend/core/app_settings_api.py`, `backend/config/urls.py`. Test: `backend/core/tests/test_app_settings_more.py`.

**Interfaces — Produces:**
- `SettingDef` + campi `unit: str = ""`, `help: str = ""` (anche nella GET di `all_settings`).
- Helper: `waiting_reasons() -> list[tuple[str, str]]` (chiave, etichetta), `waiting_reason_label(key: str) -> str`, `upload_max_bytes(kind: str) -> int` con `kind in {"issue","contract","po","expense","feedback"}`, `int_setting(key) -> int` (alias tipizzato di `get_setting`).
- `GET /api/app-settings/public/` (chiunque abbia accesso ad Archie, come `/api/vendors/`): `{"waiting_reasons": [{"key","label"}], "maintenance_default_alert_days": int, "upload_max_mb": {kind: int}}`.

- [ ] Test che falliscono: tutte le 14 chiavi nel registro con predefiniti della spec; `waiting_reasons()` di default = `[("philips","Philips"), …, ("altro","Altro")]`; `upload_max_bytes("issue") == 25*1024*1024`; `set_settings({"uploads.issue_max_mb": 26})` → errore; riga `AppSetting` con valore `"999"` per `notifications.digest_hour` → `int_setting` = 8; `/public/` risponde 200 a un utente Archie senza permessi speciali e 403 a un utente Portal.
- [ ] `PYTEST core/tests/test_app_settings_more.py` → FAIL; implementa; → PASS; commit `feat(core): nuove voci delle Impostazioni di Archie`.

### Task 2: Valori usati dal codice

**Files:** `backend/notifications/maintenance_office.py` (WINDOW_DAYS), `notifications/management/commands/refresh_notifications.py` (in_30), `notifications/management/commands/send_deadline_digest.py` (SEND_HOUR, DEADLINE_WINDOW_DAYS), `contracts/management/commands/send_contract_reminders.py` (SEND_HOUR), `issues/management/commands/close_resolved_issues.py` + `issues/api.py:_auto_close_at` (48h → `issues.autoclose_days`), `crm/api.py` (CONTRACT_EXPIRING_DAYS), `core/api.py` (HIDE_COMPLETED_AFTER_DAYS ×2), `maintenance/models.py`+serializer piano (default `alert_days_before` = `maintenance.default_alert_days` quando non inviato), upload in `issues/api.py`, `contracts/api.py`, `purchaseorders/api.py`, `expenses/api.py`, `feedback/api.py`. Test: `backend/core/tests/test_app_settings_usage.py`.

- [ ] Test che falliscono (uno per uso): email ufficio con finestra 10 non include una scadenza a 20 giorni; notifiche in-app con finestra 10 idem; `send_deadline_digest` con ora 9 non invia alle 8 e invia alle 9 (patch di `timezone.localtime`); `close_resolved_issues` con 5 giorni non chiude una risolta 3 giorni fa; KPI cliente `expiring_days == 30` dopo l'impostazione; task completato 5 giorni fa visibile con `hide_completed_days=10`; piano creato senza `alert_days_before` prende 21 se impostato 21; upload issue da 2 MB con limite 1 → 400 con «1 MB» nel messaggio.
- [ ] → FAIL; implementa (letture al momento dell'uso, mai a import); → PASS; `PYTEST` di `notifications issues contracts crm core maintenance expenses purchaseorders feedback`; commit `feat: i valori delle Impostazioni di Archie sostituiscono quelli fissi`.

### Task 3: Motivi dell'attesa da elenco

**Files:** `backend/issues/models.py`, `backend/core/models.py` (togli `choices` da `waiting_reason`, migrazioni nuove `issues` e `core`), `backend/issues/api.py`, `backend/core/api.py` (validazione + `waiting_reason_label` da `waiting_reason_label()`), `frontend/src/features/issues/types.ts` (`WAITING_REASON_META` → hook `useWaitingReasons()` da `/app-settings/public/`), usi in `IssueDetail.tsx`, `AreaTaskDialog.tsx` e dove compare `WAITING_REASON_META`. Test: `backend/issues/tests/test_waiting_reasons_setting.py`, test frontend esistenti aggiornati.

- [ ] Test che falliscono: con elenco «Philips\nSiemens» una issue messa in attesa con `siemens` → 200 e label «Siemens»; con `elco` (tolto) → 400; issue già in attesa con `elco` e PATCH del titolo → 200, label «Elco»; stesso per i task di area.
- [ ] → FAIL; implementa; frontend: le scelte vengono dall'endpoint, l'etichetta di un motivo fuori elenco arriva dal server (`waiting_reason_label`); → PASS (pytest + vitest); commit `feat(issues): motivi dell'attesa dalle Impostazioni di Archie`.

### Task 4: Tariffa €/km nella finestra Utente

**Files:** `backend/core/admin_users_api.py` (lettura `km_rate`, scrittura `km_rate`), `frontend/src/types/adminUsers.ts`, `frontend/src/features/users/UserDetailModal.tsx` (+ test). Test backend: `backend/core/tests/test_admin_user_km_rate.py`.

**Produces:** campo `km_rate: string | null` (decimale come stringa, es. `"0.350"`) in lettura su `/api/admin-users/`; in scrittura `km_rate` (numero o stringa), 0–9.999, max 3 decimali; crea `ExpenseKmRate` alla prima scrittura.

- [ ] Test che falliscono: PATCH `{"km_rate": "0.35"}` → 200, DB `0.350`, risposta `"0.350"`; `-1` → 400; `"0.3555"` → 400; finestra Utente: campo «Tariffa €/km» invia `km_rate`.
- [ ] → FAIL; implementa; → PASS; commit `feat(users): tariffa €/km nella finestra Utente`.

### Task 5: Pagina Impostazioni, avviso dei piani, allegati nell'interfaccia, chiusura

**Files:** `frontend/src/pages/AppSettings.tsx` (+ `AppSettings.test.tsx`), `frontend/src/features/settings/appSettingsApi.ts` (tipi `unit`, `help`, `getPublic()`), `frontend/src/features/maintenance/PlanDialog.tsx` (avviso iniziale dal pubblico), `frontend/src/features/issues/IssueAttachments.tsx` (limite dal pubblico al posto di «25 MB»), `CHANGELOG.md`.

- [ ] Test che falliscono: la pagina mostra le sezioni «Issue», «Notifiche», «Task di area», «Allegati» con le voci, unità e aiuto; cambiare «Chiusura automatica» a 5 e salvare manda `{"issues.autoclose_days": 5}`; i motivi dell'attesa si modificano come i Vendor (una voce per riga); valori fuori limite bloccano il salvataggio; `PlanDialog` nuovo parte con l'avviso pubblico (21 se il server dice 21); `IssueAttachments` rifiuta prima dell'invio un file oltre il limite pubblico e lo dice nel testo.
- [ ] → FAIL; implementa (componente generico per `int` con unità e per `lines`; le sezioni esistenti restano come sono); → PASS.
- [ ] Catena di verifica: backend `PYTEST` tutto, `check`, `makemigrations --check`; `frontend/` `tsc -b --force`, `npm run build`, `npm run lint` (≤ 4), `npx vitest run`; `frontend-portal/` `tsc` e `build`.
- [ ] CHANGELOG (`### Added` sotto `[Unreleased]`); rebuild dev + `migrate`; commit `feat(settings): nuove sezioni nella pagina Impostazioni di Archie`.
