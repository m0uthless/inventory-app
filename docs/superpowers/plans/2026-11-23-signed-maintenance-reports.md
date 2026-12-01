# Rapportini di manutenzione firmati dal telefono — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Il tecnico compila sul posto, dal telefono, il «Rapporto d'intervento tecnico» (Biotron o Medical Imaging) di una scadenza di manutenzione, tecnico e cliente firmano col dito, il server crea rapportino + numero + PDF firmato e lo blocca.

**Architecture:** Nuovo modello `MaintenanceReport` (1:1 con `MaintenanceEvent`, `on_delete=PROTECT`) con istantanea dei dati e firme PNG in media privata; numerazione per azienda con contatore in transazione; PDF ReportLab in `maintenance/report_pdf.py` salvato in `MaintenanceEvent.pdf_file`. Frontend: pagina mobile `/m/rapportino` fuori da `AppLayout`, firma su canvas, bozza in `localStorage`; in ufficio segno «Firmato» e controlli PDF nascosti.

**Tech Stack:** Django 5 + DRF, ReportLab 5 (già in `requirements.txt`), React 19 + MUI v7, vitest.

**Spec:** `docs/superpowers/specs/2026-11-23-signed-maintenance-reports-design.md` (leggerla prima di ogni task). Moduli di riferimento: `docs/moduli_cartacei/biotron.pdf`, `docs/moduli_cartacei/medical_imaging.pdf`.

## Global Constraints

- Lavoro su `develop`, mai su `main`. Commit con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Test backend sul working tree: `BT="docker compose -f docker-compose.yml -f docker-compose.dev.yml run --rm --no-deps -v ./backend:/app --entrypoint '' backend"` poi `$BT pytest maintenance -q` (l'immagine dev non monta il codice).
- Ogni nuova azione/`permission_classes` deve includere `IsInternalOrPortalDedicatedApp`; tutto sotto `/api/maintenance-events/` (già coperto dallo switch del modulo Manutenzione).
- Media privata: firme in `maintenance_reports/`, servite solo via API; in `nginx/backend.conf` la coppia `location ^~ /api/media/maintenance_reports/ { return 404; }` e `location ^~ /media/maintenance_reports/ { return 404; }`.
- Migrazione nuova `maintenance.0013_*`; mai modificare le esistenti.
- Aziende: chiavi `biotron` e `medical_imaging`; etichette «Biotron S.p.A.» e «Medical Imaging srl».
- Tipo di intervento (una sola scelta), chiavi e testi stampati: `warranty` «Riparazioni in garanzia», `out_of_warranty` «Riparazione fuori garanzia», `installation` «Installazione, collaudo e training», `contract` «Riparazione su contratto» (predefinito).
- Luogo: `in_house` «In sede», `on_site` «Presso il cliente» (predefinito), `pickup` «Ritiro apparecchio», `other` (testo in `place_other`).
- Clausola stampata identica: «Non ricevendo il Vs. buono d'ordine entro 15 gg procederemo comunque alla fatturazione dell'intervento tecnico.»
- Testi UI in italiano. Usare `useTheme()`, mai `import { theme }`.
- Catena finale: `tsc -b --force` → `npm run build` → `npm run lint` (baseline `frontend/` 4 warning, 0 errori) → `npx vitest run` (baseline 438 + i nuovi); backend `manage.py check`, `makemigrations --check --dry-run`, `pytest -q`, mypy.
- CHANGELOG sotto `## [Unreleased]`, sezioni in inglese (`Added`/`Security`), testo in italiano come le voci esistenti. Niente zip: alla fine rebuild dello stack dev.

## Review Focus

1. **Invio ripetuto** (rete che cade dopo che il server ha salvato, doppio tocco su «Invia»): non deve nascere un secondo rapportino né bruciare un numero → `client_uuid` univoco; stesso uuid = risposta 200 con il rapportino già creato (test in Task 3).
2. **Firma vuota o quasi** (tocco accidentale): «Conferma» disabilitato finché il tratto è troppo corto; il server rifiuta PNG mancanti, non PNG o oltre 300 KB (test in Task 3 e Task 5).
3. **Scorrimento della pagina mentre si firma** su iPhone/Android: il canvas ha `touch-action: none` e la firma occupa lo schermo (test in Task 5 che verifica lo stile).
4. **Login scaduto sul posto**: `/m/rapportino/...` senza sessione porta a `/login` e poi torna alla stessa scadenza con la bozza intatta (test in Task 6).
5. **Cancellazioni indirette** di un firmato: purge di piano, tecnico, inventario o device con rapportini firmati nel Cestino, `reset`, `set-not-planned`, PATCH di `pdf_file` → tutte bloccate (test in Task 4).

---

### Task 1: Modello, numerazione, impostazioni, nginx

**Files:**
- Modify: `backend/maintenance/models.py` (nuove classi in fondo)
- Create: `backend/maintenance/migrations/0013_maintenance_report.py` (via `makemigrations maintenance`)
- Create: `backend/maintenance/reports.py` (costanti + numerazione)
- Modify: `backend/core/app_settings.py` (2 impostazioni + controllo)
- Modify: `nginx/backend.conf` (coppia 404)
- Modify: `backend/maintenance/admin.py` (registrazione sola lettura)
- Test: `backend/maintenance/tests/test_report_numbering.py`

**Interfaces:**
- Produces:
  - `class ReportCompany(TextChoices)`: `BIOTRON="biotron"`, `MEDICAL_IMAGING="medical_imaging"`.
  - `class InterventionType(TextChoices)`, `class InterventionPlace(TextChoices)` con chiavi e testi dei Global Constraints.
  - `class MaintenanceReport(TimeStampedModel)`: `event = OneToOneField(MaintenanceEvent, on_delete=PROTECT, related_name="report")`, `company`, `number: PositiveIntegerField`, `client_uuid: UUIDField(unique=True)`, `intervention_type`, `request_text: TextField`, `request_date: DateField(null)`, `work_done: TextField`, `instruments: JSONField(default=list)` (lista di `{"type","model","serial"}`), `spare_parts: JSONField(default=list)` (lista di stringhe), `place`, `place_other: CharField(blank)`, `start_time/end_time: TimeField(null)`, `hours_text: CharField(blank)`, `km: PositiveIntegerField(null)`, istantanea `customer_name`, `customer_address` (testo multiriga), `device_text` (testo multiriga apparecchio), `tech_name`, `customer_signer_name`, `tech_signature`/`customer_signature: ImageField(upload_to="maintenance_reports/")`, `signed_at: DateTimeField`, `created_by: FK User SET_NULL`. `UniqueConstraint(fields=["company","number"], name="uq_maint_report_company_number")`.
  - `class ReportCounter(models.Model)`: `company` (unique, choices), `last_number: PositiveIntegerField(default=0)`.
  - `maintenance.reports.allocate_number(company: str) -> int` — da chiamare dentro `transaction.atomic()`; `select_for_update` sul contatore (creato se manca), `n = max(last_number + 1, get_setting(f"maintenance.report_next_{company}"))`, salva `last_number=n`, ritorna `n`.
  - `maintenance.reports.last_number(company: str) -> int`.
  - Impostazioni `maintenance.report_next_biotron` «Prossimo numero rapportino Biotron» e `maintenance.report_next_medical_imaging` «Prossimo numero rapportino Medical Imaging», kind `int`, default 1, min 1, max 9_999_999, sezione `maintenance`.

- [ ] **Step 1: Test che falliscono** in `test_report_numbering.py`:
  - `test_first_number_uses_setting`: impostazione Biotron = 31168, `allocate_number("biotron")` → 31168, poi → 31169.
  - `test_companies_are_independent`: Biotron e Medical Imaging hanno sequenze separate.
  - `test_setting_lower_than_last_is_rejected`: dopo aver usato 31169, `set_settings({"maintenance.report_next_biotron": 31000}, user)` solleva `SettingError` il cui messaggio contiene `31169`; `31170` è accettato.
  - `test_setting_raised_jumps_ahead`: impostazione a 32000 dopo 31169 → prossimo 32000.
  - `test_number_unique_per_company`: due `MaintenanceReport` con stessa (company, number) → `IntegrityError`.
- [ ] **Step 2:** `$BT pytest maintenance/tests/test_report_numbering.py -q` → FAIL (import).
- [ ] **Step 3:** Implementare modelli, `reports.py`, impostazioni. Il controllo «non minore dell'ultimo usato» va in `_coerce` accanto a `issues.waiting_reasons`, per le chiavi `maintenance.report_next_*`: valore `<= last_number(company)` → `SettingError(f"Deve essere maggiore dell'ultimo numero usato ({last})")`. Poi `makemigrations maintenance` → `0013`. Admin: `MaintenanceReport` sola lettura. Nginx: la coppia 404.
- [ ] **Step 4:** test → PASS; `makemigrations --check --dry-run` pulito.
- [ ] **Step 5:** Commit `feat(maintenance): modello dei rapportini firmati e numerazione per azienda`.

### Task 2: Generatore del PDF

**Files:**
- Create: `backend/maintenance/report_pdf.py`
- Create: `backend/maintenance/report_assets/biotron_logo.png`, `medical_imaging_logo.png` (ritagliati dalle scansioni in `docs/moduli_cartacei/`, sfondo bianco reso trasparente o pulito; sostituibili più avanti con i file di Fede)
- Test: `backend/maintenance/tests/test_report_pdf.py`

**Interfaces:**
- Consumes: `MaintenanceReport` (Task 1).
- Produces: `build_report_pdf(report: MaintenanceReport) -> bytes` (A4, ReportLab canvas). Legge solo i campi istantanea del report + `report.event.performed_at`, mai l'asset vivo.
- `COMPANIES: dict[str, CompanyProfile]` in `report_pdf.py`, `CompanyProfile` dataclass: `label`, `header_lines: list[str]`, `accent: str` (hex), `logo: Path`. Testi copiati dai cartacei:
  - Biotron: «BIOTRON S.p.A.», «Erogazione di servizi di manutenzione ed assistenza su dispositivi elettromedicali», «Via Avati, 43 - 40054 Budrio (BO)», «Tel. (051) 692.02.77 - Fax (051) 803.642», «E-mail: info@biotron.it»; accento rosso `#E0313A`.
  - Medical Imaging: «Medical Imaging srl», «Via Guizzardi, 1 - 40054 Budrio (BO)», «Tel. 051/803674 - Fax 051/803642», «Codice Fiscale e Partita IVA 04318750371», «Capitale Sociale € 52.000,00», «R.I. 151613 - R.E.A. 386149», sottotitolo logo «Materiali e Attrezzature per la Sanità»; accento blu `#4A7FC1`.

- [ ] **Step 1: Test che falliscono** (nessuna libreria di lettura PDF nel progetto: i test chiamano `build_report_pdf(report, compress=False)`, che usa `canvas.Canvas(..., pageCompression=0)`, e cercano le stringhe nei byte; le pagine si contano con `data.count(b"/Type /Page\n")` o equivalente stabile):
  - `test_biotron_pdf_contains_header_number_and_fields`: testo contiene «BIOTRON», il numero, «LAVORO ESEGUITO», «STRUMENTI UTILIZZATI», la clausola, `customer_signer_name`, «INIZIO LAVORO».
  - `test_medical_imaging_has_hours_not_instruments`: contiene «Medical Imaging srl», «ORE DI LAVORO», `hours_text`; non contiene «STRUMENTI UTILIZZATI».
  - `test_long_content_adds_continuation_page`: `work_done` di 80 righe e 30 ricambi → 2 pagine, la seconda contiene «Continuazione» e lo stesso numero; nessuna riga persa (ultima riga presente).
  - `test_missing_snapshot_fields_render_blank`: `customer_address=""`, `device_text=""` → nessuna eccezione.
- [ ] **Step 2:** test → FAIL.
- [ ] **Step 3:** Implementare `build_report_pdf(report, compress=True)`. Disposizione fedele ai cartacei (stesse sezioni, stesso ordine, bande colorate con l'accento dell'azienda, caselle con ☒/☐ per tipo e luogo); firme disegnate con `drawImage` nei due riquadri, nome sotto. Righe che non stanno nei riquadri → pagina «Continuazione — Rapporto n. N» con il resto.
- [ ] **Step 4:** test → PASS. Generare un PDF di prova per entrambe le aziende in scratchpad e guardarlo (Read) accanto ai cartacei; correggere fino a fedeltà.
- [ ] **Step 5:** Commit `feat(maintenance): PDF del rapporto d'intervento Biotron e Medical Imaging`.

### Task 3: Endpoint `signed-report`

**Files:**
- Create: `backend/maintenance/api/signed_report.py` (serializer + servizio)
- Modify: `backend/maintenance/api/events.py` (azione sul viewset)
- Test: `backend/maintenance/tests/test_signed_report.py`

**Interfaces:**
- Consumes: `allocate_number`, `build_report_pdf`, `MaintenanceEventViewSet._recalculate_plan_due_date`, `can_edit_plan`, `is_followed`.
- Produces: `POST /api/maintenance-events/signed-report/` (JSON). Corpo:
  `{client_uuid, plan, inventory | device, performed_at, result: "ok"|"ko"|"partial", tech, company, intervention_type, request_text, request_date|null, work_done, instruments: [{type,model,serial}], spare_parts: [str], place, place_other, start_time, end_time, hours_text, km|null, customer_signer_name, tech_signature, customer_signature}` (firme = data URL `data:image/png;base64,...`).
  Risposta 201 = `MaintenanceEventSerializer` (con `report`, Task 4); stesso `client_uuid` già usato dallo stesso utente → 200 con lo stesso evento; da un altro utente → 409.
- `create_signed_report(user, data) -> tuple[MaintenanceEvent, bool]` (bool = creato) in `signed_report.py`.

- [ ] **Step 1: Test che falliscono** (utenti con `core.testing.make_archie_user()` + `add_maintenanceevent`):
  - `test_creates_event_report_pdf_and_advances_due`: 201; evento con `notes == work_done`, `pdf_file` presente e inizia con `%PDF`, `report.number` = impostazione, `plan.next_due_date` avanzata come in `perform_create`; Audit con azienda e numero, senza i byte delle firme.
  - `test_snapshot_fields`: `customer_name`, `customer_address` (sito: nome, indirizzo, città), `device_text` per inventario (tipo · hostname/K-number · S/N) e per device (tipo · costruttore modello · S/N), `tech_name`.
  - `test_same_uuid_is_idempotent`: due POST uguali → 201 poi 200, un solo evento, contatore avanzato di 1.
  - `test_note_required_for_ko_and_partial`: `result="ko"` con `work_done` vuoto → 400.
  - `test_signature_validation`: firma mancante, non PNG, o > 300 KB → 400 col campo; `customer_signer_name` vuoto → 400.
  - `test_area_and_permissions`: senza `add_maintenanceevent` → 403; piano di un'altra area → 403; device non seguito → 400; utente Portal → 403.
  - `test_pdf_failure_rolls_back`: `build_report_pdf` che solleva → 500/400, nessun evento, nessun report, nessun file in `maintenance_reports/`, contatore invariato.
  - `test_hours_after_midnight`: start 23:30, end 01:15 → accettato.
- [ ] **Step 2:** test → FAIL.
- [ ] **Step 3:** Implementare. Tutto in `transaction.atomic()`: valida → crea evento (stesse regole del serializer di oggi) → `allocate_number` → report con istantanea → PDF → `event.pdf_file.save(f"rapportino_{company}_{number}.pdf", ...)` → ricalcolo scadenza (estrarre `_recalculate_plan_due_date` in una funzione di modulo riusata da entrambi) → audit. File salvati registrati con `transaction.on_commit`/pulizia in `except` per non lasciare orfani. L'azione: `@action(detail=False, methods=["post"], url_path="signed-report", parser_classes=[JSONParser])` con i permessi di default del viewset.
- [ ] **Step 4:** test → PASS; tutta `maintenance` verde.
- [ ] **Step 5:** Commit `feat(maintenance): endpoint del rapportino firmato`.

### Task 4: Firmato = bloccato, eliminazione e serializer

**Files:**
- Modify: `backend/maintenance/api/events.py`
- Modify: `backend/core/purge_policy.py`
- Test: `backend/maintenance/tests/test_signed_report_lock.py`

**Interfaces:**
- Produces: campo in sola lettura `report` su `MaintenanceEventSerializer`: `null` oppure `{company, company_label, number, signed_at, customer_signer_name}`; filtro `?signed=true|false`.

- [ ] **Step 1: Test che falliscono**:
  - `test_patch_signed_rejected`: PATCH di qualunque campo (`notes`, `result`, `tech`, `performed_at`, `pdf_file`) → 409 `{"detail": "Rapportino firmato: non si modifica."}`.
  - `test_upload_delete_pdf_set_not_planned_reset_rejected`: `upload-pdf`, `delete-pdf`, `set-not-planned`, `reset` → 409.
  - `test_soft_delete_and_restore_keep_lock`: DELETE → nel Cestino; `restore` → torna, ancora 409 su PATCH, stesso numero.
  - `test_purge_blocked_everywhere`: con un firmato nel Cestino, purge di quel rapportino, del piano, del tecnico, dell'inventario/device (singolo e bulk) → bloccato con motivo «rapportini firmati»; nessun dato cancellato.
  - `test_unsigned_unchanged`: un rapportino senza report si comporta come oggi (PATCH, upload, reset ok).
  - `test_serializer_report_field_and_filter`.
- [ ] **Step 2:** test → FAIL.
- [ ] **Step 3:** Implementare: helper `_ensure_not_signed(event)` in `perform_update`, `upload_pdf`, `delete_pdf`, `set_not_planned`, `reset_maintenance`. In `purge_policy.get_purge_blockers` aggiungere per `MaintenanceEvent` (se il viewset fa purge passa da qui) e per piano, tecnico, inventario, device un blocker sui rapportini firmati **compresi quelli nel Cestino** (`MaintenanceEvent.objects.filter(<rel>, report__isnull=False)`), etichetta «rapportini firmati» (per Device etichetta neutra «dati collegati» come oggi). Il `PROTECT` del modello resta l'ultima difesa.
- [ ] **Step 4:** test → PASS; `pytest -q` tutto verde.
- [ ] **Step 5:** Commit `feat(maintenance): i rapportini firmati sono bloccati e non si eliminano definitivamente`.

### Task 5: Componente firma

**Files:**
- Create: `frontend/src/features/maintenance/mobile/SignaturePad.tsx`
- Test: `frontend/src/features/maintenance/mobile/SignaturePad.test.tsx`

**Interfaces:**
- Produces: `<SignaturePad title: string; subtitle?: string; onConfirm: (pngDataUrl: string) => void; onCancel: () => void />` — schermo intero (MUI `Dialog fullScreen`), canvas a tutta area con `touch-action: none`, pointer events (dito, penna, mouse), tratto nero, «Cancella», «Conferma». Export PNG ridotto a max 1200 px di larghezza, sfondo trasparente. Canvas scritto a mano (niente dipendenze).
- `MIN_STROKE_POINTS = 15`: sotto questa soglia «Conferma» è disabilitato.

- [ ] **Step 1: Test che falliscono**: canvas ha stile `touch-action: none`; «Conferma» disabilitato all'inizio e dopo un tocco singolo; abilitato dopo un tratto simulato di ≥15 punti (pointerdown/move/up); «Cancella» lo disabilita di nuovo; `onConfirm` riceve una stringa che inizia con `data:image/png`. (In jsdom mockare `getContext`/`toDataURL`.)
- [ ] **Step 2:** `npx vitest run src/features/maintenance/mobile/SignaturePad.test.tsx` → FAIL.
- [ ] **Step 3:** Implementare.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `feat(maintenance): firma col dito`.

### Task 6: Pagina mobile `/m/rapportino`

**Files:**
- Create: `frontend/src/pages/m/MaintenanceReportMobile.tsx` (contenitore e passi)
- Create: `frontend/src/features/maintenance/mobile/reportDraft.ts` (bozza + mappatura verso l'API)
- Create: `frontend/src/features/maintenance/mobile/steps/*.tsx` (un file per passo, nomi a scelta)
- Modify: `frontend/src/App.tsx` (route fuori da `AppLayout`, dentro `RequireAuth` + `ModuleGate` Manutenzione + permesso `maintenance.add_maintenanceevent`)
- Modify: `frontend/src/modules/moduleRegistry.ts` (aggiungere `'/m/rapportino'` alle `routes` di `maintenance`)
- Test: `frontend/src/features/maintenance/mobile/reportDraft.test.ts`, `frontend/src/pages/m/MaintenanceReportMobile.test.tsx`

**Interfaces:**
- Consumes: `GET /maintenance-plans/todo/?target=&due=overdue|next30&search=` (righe con `plan_id`, `inventory_id`|`device_id`, `customer_name`, `site_name`, scadenza), `GET /techs/`, `POST /maintenance-events/signed-report/` (Task 3), `SignaturePad` (Task 5).
- Produces: route `/m/rapportino` (elenco) e `/m/rapportino/:planId/:target/:targetId` (`target` = `inventory`|`device`) — usata dal link/QR di Task 7.
- `reportDraft.ts`: `type ReportDraft` (tutti i campi del corpo di Task 3 tranne le firme, più `client_uuid`), `loadDraft(key)`, `saveDraft(key, d)`, `clearDraft(key)` con `key = "archie.mreport." + planId + "." + target + "." + targetId`, ogni accesso in try/catch; `newDraft(row, lastCompany, lastTechId)` con predefiniti: `intervention_type="contract"`, `place="on_site"`, `request_text="Manutenzione programmata — " + planTitle`, `request_date = scadenza`, `performed_at = oggi`, `client_uuid = crypto.randomUUID()`; `computeHours(start, end) -> string` («2 h 15», oltre mezzanotte); `toPayload(d, techSig, custSig)`. Ultima azienda e ultimo tecnico ricordati in `localStorage` (`archie.mreport.company`, `archie.mreport.tech`).

Passi: 1 Cosa (elenco + ricerca + interruttore IT Asset | Device) → 2 Intestazione (due pulsanti grandi con logo) → 3 Intervento (tipo, richiesta, data richiesta, esito, tecnico, data) → 4 Lavoro (lavoro eseguito; strumenti solo Biotron; ricambi; righe aggiungibili) → 5 Dove e quanto (luogo, inizio/fine, ore calcolate modificabili, km) → 6 Riepilogo → firma tecnico → firma cliente + nome → Invia. Dopo l'invio: «Rapportino n. N salvato» + «Apri il PDF» (`/api/maintenance-events/{id}/pdf/`) + «Nuovo rapportino»; bozza cancellata. Errore di rete: resta sul riepilogo con le firme in memoria e «Riprova» (stesso `client_uuid`). Layout per 360 px, pulsanti alti ≥ 48 px, una colonna.

- [ ] **Step 1: Test che falliscono**: `reportDraft.test.ts` (predefiniti, `computeHours` 08:00–10:15 → «2 h 15» e 23:30–01:15 → «1 h 45», salva/ricarica/cancella, `localStorage` che lancia non rompe nulla, `toPayload` senza `instruments` per Medical Imaging); `MaintenanceReportMobile.test.tsx` (senza sessione → redirect a `/login` con `from` = URL completo; da URL con scadenza salta al passo 2; KO senza lavoro eseguito blocca «Avanti»; invio chiama l'API con lo stesso `client_uuid` anche al «Riprova»; dopo il successo la bozza è cancellata).
- [ ] **Step 2:** → FAIL.
- [ ] **Step 3:** Implementare. Verificare che `Login.tsx` riporti a `from` comprensivo del path `/m/...`; se no, correggerlo.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `feat(maintenance): pagina del rapportino dal telefono`.

### Task 7: Ufficio — segno «Firmato», link e QR, CHANGELOG

**Files:**
- Modify: `frontend/src/pages/maintenanceTypes.ts` (campo `report`)
- Modify: `frontend/src/pages/Rapportini.tsx` (colonna/segno, azioni PDF nascoste, «Carica un PDF per tutti» salta i firmati, filtro «Firmati»)
- Modify: `frontend/src/features/maintenance/EventDetailCard.tsx` (riga «Firmato · Biotron n. 31170 · firmato da <nome>»; niente Carica/Sostituisci/Rimuovi; niente «Segna come non prevista»)
- Modify: `frontend/src/features/maintenance/TodoDetailCard.tsx` («Compila sul telefono»: dialogo con QR del link assoluto `/m/rapportino/:planId/:target/:targetId` e «Copia link»), solo se `canRegister`
- Modify: `frontend/package.json` (dipendenza `qrcode` versione esatta + `@types/qrcode`)
- Modify: `CHANGELOG.md`
- Test: aggiornare `TodoDetailCard.test.tsx`; nuovo `EventDetailCard.test.tsx` (o nel test esistente di Rapportini)

- [ ] **Step 1: Test che falliscono**: con `report` presente la scheda mostra «Firmato · Biotron n. 31170» e non ha «Carica il PDF»/«Sostituisci il PDF»; `TodoDetailCard` mostra «Compila sul telefono» e il dialogo contiene il link `/m/rapportino/5/inventory/12`.
- [ ] **Step 2:** → FAIL. **Step 3:** implementare. **Step 4:** → PASS.
- [ ] **Step 5:** CHANGELOG (`### Added` sotto `## [Unreleased]`: rapportini firmati dal telefono, numerazione, impostazioni; `### Security` se serve: firme in media privata). Commit `feat(maintenance): rapportini firmati in ufficio e link per il telefono`.

### Task 8: Verifica completa e pubblicazione in dev

- [ ] **Step 1:** Backend: `$BT python manage.py check`, `$BT python manage.py makemigrations --check --dry-run`, `$BT pytest -q`, `$BT python -m mypy --config-file mypy.ini .` → tutto verde.
- [ ] **Step 2:** `frontend/`: `npx tsc -b --force`, `npm run build`, `npm run lint` (≤ 4 warning, 0 errori), `npx vitest run` (tutti verdi). Rigenerare `src/api/generated.ts` come da CLAUDE.md se il progetto lo richiede per i tipi usati.
- [ ] **Step 3:** Rebuild dev: `docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build backend cron frontend backend_nginx`, poi `exec backend python manage.py migrate maintenance` (applica `0013`).
- [ ] **Step 4:** Prova nel browser (Playwright, viewport 390×844): login, scadenza demo → compila Biotron con strumenti e ricambi → due firme → invio → apri il PDF e confrontarlo col cartaceo; ripetere Medical Imaging; in ufficio il rapportino risulta «Firmato», PDF non sostituibile; `/media/maintenance_reports/...` → 404.
- [ ] **Step 5:** Aggiornare memoria e `docs/restyle-todo.md` se serve; commit finale.
