# PO per area e rapporto d'intervento richiesto — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** I PO hanno un'area (visibilità come i piani di manutenzione); l'ufficio chiede al «Seguito da» il rapporto d'intervento firmato su un PO, il tecnico lo riceve come notifica e lo compila dal telefono senza vedere la pagina PO.

**Architecture:** `purchaseorders/visibility.py` ricalca `maintenance/visibility.py`. Il rapportino firmato `maintenance.MaintenanceReport` diventa generale (esattamente uno fra `event` e `purchase_order`) con `performed_at` e `pdf_file` propri per i PO. Nuovo `purchaseorders.PurchaseOrderReportRequest` + API per l'ufficio (azioni sul PO) e per il tecnico (`/api/po-report-requests/`). La pagina `/m/rapportino` ha un secondo ingresso `/m/rapportino/po/:requestId`.

**Tech Stack:** Django 5 + DRF, ReportLab, React 19 + MUI v7, vitest.

**Spec:** `docs/superpowers/specs/2026-11-24-po-areas-and-reports-design.md` (leggerla). Base esistente: `docs/superpowers/specs/2026-11-23-signed-maintenance-reports-design.md`.

## Global Constraints

- Lavoro su `develop`, mai su `main`. Commit con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Test backend sul working tree: `docker compose -f docker-compose.yml -f docker-compose.dev.yml run --rm --no-deps -v ./backend:/app --entrypoint '' backend pytest <path> -q`; prima del commit tutto `pytest -q` (6 min). File creati dal container: controllare che non restino di root.
- Frontend (`frontend/`): comandi **uno alla volta** (la macchina ha poca RAM: `tsc` + `vitest` insieme sono stati uccisi): `npx tsc -b --force`, `npm run build`, `npm run lint` (baseline 4 warning, 0 errori), `npx vitest run`.
- Ogni nuova vista/azione con `permission_classes` propri include `IsInternalOrPortalDedicatedApp`. Nuovo segmento API `po-report-requests` registrato nel modulo `purchase_orders` di `core/modules.py`; route `/m/rapportino/po` nel `moduleRegistry.ts` del modulo PO.
- Area: FK `attendance.LeaveArea`, area dell'utente = `user.profile.leave_area_id`. Nuovo permesso `purchaseorders.view_all_areas` «Vede i PO di tutte le aree».
- Tipi di notifica nuovi: `po_report_request` «Rapporto d'intervento da fare», `po_report_signed` «Rapporto d'intervento firmato»; `source_key` = id della richiesta; non toccati da `refresh_notifications`.
- Un solo rapportino **attivo** (non nel Cestino) per PO; firmato = bloccato e mai eliminato definitivamente (PROTECT + purge bloccato), come i firmati di manutenzione.
- Media privata: il PDF del rapportino su PO in `MaintenanceReport.pdf_file` (`upload_to="maintenance_reports/"`, già 404 in nginx), servito solo via API.
- Migrazioni nuove (`maintenance.0015_*`, `purchaseorders.0009_*`…); mai modificare quelle applicate.
- Testi UI in italiano, `useTheme()`, niente import statico del tema. CHANGELOG sotto `## [Unreleased]` (sezioni inglesi), niente header di versione.

## Review Focus

1. **Tecnico che tenta di leggere un PO o una richiesta non sua** (id indovinato): 404 su `/api/po-report-requests/<id>/` e su `/api/purchase-order-entries/` senza permessi PO; i campi esposti al tecnico non includono mai importi, documenti, stato, note (test Task 5).
2. **Doppio invio dal telefono** sulla stessa richiesta (rete che cade): stesso `client_uuid` → nessun secondo rapportino né numero bruciato; un secondo `client_uuid` sulla richiesta già fatta → 409 (test Task 5).
3. **«Seguito da» cambiato o tolto mentre la richiesta è aperta**: la notifica del vecchio sparisce e il vecchio riceve 404 sulla richiesta (test Task 4).
4. **Utente con area che chiama `summary`/`totals`/documenti di un PO di un'altra area**: dati esclusi / 404 (test Task 1).
5. **Rapportini di manutenzione già esistenti dopo la migrazione**: PDF, blocco e purge invariati; numerazione condivisa che continua (test Task 3).

---

### Task 1: Area sui PO (backend)

**Files:**
- Modify: `backend/purchaseorders/models.py` (campo `area`, Meta permissions)
- Create: `backend/purchaseorders/visibility.py`, migrazione `purchaseorders/migrations/0009_*`
- Modify: `backend/purchaseorders/api.py` (queryset, serializer, `?area=`, controllo di modifica, azioni)
- Test: `backend/purchaseorders/tests/test_po_areas.py`

**Interfaces:**
- Produces: `PurchaseOrderEntry.area` (FK `attendance.LeaveArea`, SET_NULL, null, `related_name="purchase_orders"`, verbose «Area»); `Meta.permissions += [("view_all_areas", "Vede i PO di tutte le aree")]`.
- `purchaseorders.visibility.visible_po_q(user, prefix: str = "") -> Q` e `can_edit_po(user, entry) -> bool` con le stesse regole di `maintenance/visibility.py`.
- Serializer PO: `area` (id, scrivibile), `area_label` (sola lettura). In creazione senza `area` → area del profilo di chi crea.
- Filtro `?area=<id>|none` come `maintenance-plans`.

- [ ] **Step 1: Test che falliscono** (utenti via `core.testing.make_archie_user()` + permessi PO): `test_user_with_area_sees_own_and_unassigned`, `test_view_all_areas_perm_sees_all`, `test_user_without_area_sees_all`, `test_other_area_po_is_404_on_detail_documents_advance` (anche `revert` e `documents/<pk>`), `test_summary_and_totals_exclude_other_areas`, `test_edit_other_area_po_is_403` (PATCH, advance, revert, upload documenti, DELETE), `test_create_defaults_to_creator_area`, `test_area_filter_param` (`area=<id>` e `area=none`), `test_trash_list_respects_area` (`only_deleted=1`).
- [ ] **Step 2:** → FAIL. **Step 3:** implementare (filtro in `get_queryset` e in ogni azione che costruisce il proprio queryset; controllo `can_edit_po` in `perform_update`, `perform_destroy`, advance, revert, upload/delete documenti, restore). `makemigrations purchaseorders`. **Step 4:** → PASS + `pytest purchaseorders maintenance -q`.
- [ ] **Step 5:** Commit `feat(po): area sui Purchase Order`.

### Task 2: Area sui PO (frontend)

**Files:**
- Modify: `frontend/src/pages/PurchaseOrders.tsx` (colonna Area, interruttore area), `frontend/src/features/purchaseorders/PurchaseOrderDetailCard.tsx` (campo Area modificabile; sola lettura se non si può modificare), modulo di creazione PO (dove si crea oggi: cercare `post('/purchase-order-entries/'`)
- Modify: `frontend/src/features/maintenance/areaChoice.ts` → estrarre una versione con chiave di `localStorage` parametrica (`makeAreaChoice(key)`) usata da Manutenzione (`mt_area_choice`) e PO (`po_area_choice`); riusare `MtAreaSwitch` (rinominarlo non serve)
- Test: `frontend/src/features/purchaseorders/PurchaseOrderDetailCard.test.tsx` (estendere), `frontend/src/features/maintenance/areaChoice.test.ts` (estendere)

- [ ] **Step 1: Test che falliscono**: la scheda mostra l'area e la PATCH invia `area`; senza permesso di modifica il campo è in sola lettura; `makeAreaChoice('po_area_choice')` legge/scrive la sua chiave senza toccare `mt_area_choice`.
- [ ] **Step 2–4:** FAIL → implementare (elenco: parametri `area` come `mtAreaParams`; interruttore visibile come in Scadenze; colonna «Area») → PASS.
- [ ] **Step 5:** Commit `feat(po): area nella pagina Purchase Order`.

### Task 3: Rapportino firmato generale

**Files:**
- Modify: `backend/maintenance/models.py` (`MaintenanceReport`), `backend/maintenance/report_pdf.py` (data da `report.performed_at`), `backend/maintenance/api/signed_report.py` (riempire `performed_at`), `backend/core/purge_policy.py` (PO con rapportini firmati, anche nel Cestino, non si elimina definitivamente: etichetta «rapportini firmati»)
- Create: migrazione `maintenance/migrations/0015_*` (schema + backfill `performed_at` dagli eventi)
- Test: `backend/maintenance/tests/test_report_general.py`; tutte le suite `maintenance` esistenti devono restare verdi

**Interfaces:**
- `MaintenanceReport.event`: `OneToOneField(..., null=True, blank=True, on_delete=PROTECT, related_name="report")`.
- `MaintenanceReport.purchase_order`: `ForeignKey("purchaseorders.PurchaseOrderEntry", null=True, blank=True, on_delete=PROTECT, related_name="signed_reports")`.
- `MaintenanceReport.performed_at: DateField` (obbligatorio dopo il backfill), `MaintenanceReport.pdf_file: FileField(upload_to="maintenance_reports/", blank=True)` (usato solo per i PO).
- Vincoli: `ck_maint_report_one_target` (esattamente uno fra `event` e `purchase_order`); `uq_po_active_report` = `UniqueConstraint(fields=["purchase_order"], condition=Q(purchase_order__isnull=False, deleted_at__isnull=True))`.
- `MaintenanceReport.pdf_field` (property): `self.event.pdf_file if self.event_id else self.pdf_file`.

- [ ] **Step 1: Test che falliscono**: `test_report_needs_exactly_one_target` (nessuno / entrambi → IntegrityError), `test_one_active_report_per_po` (secondo attivo → IntegrityError; con il primo `deleted_at` impostato → ok), `test_backfill_performed_at` (chiamare la funzione della migrazione come in `test_override_consumed.py`), `test_pdf_uses_report_performed_at`, `test_po_with_signed_report_not_purged` (anche se il rapportino è nel Cestino).
- [ ] **Step 2–4:** FAIL → implementare (migrazione: AddField nullable → RunPython backfill → AlterField non null) → PASS, poi `pytest maintenance purchaseorders -q` verde.
- [ ] **Step 5:** Commit `feat(maintenance): il rapportino firmato può stare su un PO`.

### Task 4: Richiesta del rapportino (backend, lato ufficio)

**Files:**
- Modify: `backend/purchaseorders/models.py` (modello richiesta), `backend/purchaseorders/api.py` (azioni, campi, filtro, hook sul ciclo di vita), `backend/notifications/models.py` (2 tipi), `backend/notifications/management/commands/refresh_notifications.py` (verificare che non li tocchi)
- Create: `backend/purchaseorders/report_requests.py` (servizi), migrazioni `purchaseorders/0010_*`, `notifications/00xx_*` se le choices lo richiedono
- Test: `backend/purchaseorders/tests/test_report_requests.py`

**Interfaces:**
- `PurchaseOrderReportRequest(TimeStampedModel)`: `entry` FK PO (CASCADE, `related_name="report_requests"`), `requested_by` FK User (SET_NULL), `assigned_to` FK User (SET_NULL, null), `status` choices `open|done|cancelled`, `done_at`, `report` FK `maintenance.MaintenanceReport` (SET_NULL, null). `UniqueConstraint(fields=["entry"], condition=Q(status="open"), name="uq_po_open_report_request")`.
- `report_requests.can_receive(user) -> bool` (attivo e `core.access_archie` o superuser).
- `report_requests.open_request(entry, by) -> PurchaseOrderReportRequest` (errori in italiano: «Prima scegli chi segue il PO.», «<nome> non può entrare in Archie.», «Il PO ha già un rapportino firmato.», «C'è già una richiesta aperta.»), `cancel_request(req, by)`, `reassign_open_request(entry)`, `cancel_open_request(entry)`, `mark_done(req, report)`; gestiscono le notifiche (`Notification` con `source_key=str(req.id)`, link `/m/rapportino/po/<id>` per il tecnico, `/purchase-orders?apri=<entry_id>` per chi ha richiesto; `event_date` = oggi). Toglie le notifiche non lette della richiesta quando annullata/fatta/riassegnata.
- Azioni sul PO (permessi del PO + `can_edit_po`): `POST request-report/`, `POST cancel-report-request/`, `GET signed-report/pdf/`, `POST signed-report/trash/`, `POST signed-report/restore/` (409 se il PO ha già un altro rapportino attivo).
- Campi in sola lettura sul serializer PO: `report_status` (`"signed"|"requested"|null`), `signed_report` (`null` o `{id, company, company_label, number, signed_at, customer_signer_name, pdf_url}` del rapportino attivo), `report_request` (`null` o `{id, assigned_to, assigned_to_name, requested_by_name, requested_at}` della richiesta aperta). Filtro `?report=signed|requested|none`.
- Hook: cambio di `followed_by` → `reassign_open_request` (se il nuovo non `can_receive` → `cancel_open_request`); `followed_by` tolto → cancel; PO soft-delete → cancel.

- [ ] **Step 1: Test che falliscono**: richiesta crea notifica al «Seguito da» con link giusto; senza «Seguito da» / utente senza `access_archie` / con firmato attivo / con richiesta aperta → 400 col messaggio; annullo toglie la notifica; cambio «Seguito da» sposta richiesta e notifica; «Seguito da» tolto e PO nel Cestino annullano; `report_status` e filtro `report`; solo chi può modificare il PO richiede/annulla (403 per l'altra area); `refresh_notifications` non cancella le notifiche `po_report_request`.
- [ ] **Step 2–4:** FAIL → implementare → PASS + `pytest purchaseorders notifications -q`.
- [ ] **Step 5:** Commit `feat(po): richiesta del rapporto d'intervento`.

### Task 5: API del tecnico e rapportino su PO

**Files:**
- Modify: `backend/maintenance/api/signed_report.py` (estrarre la parte comune: serializer base dei campi del modulo + funzione che crea `MaintenanceReport`, firme, PDF, pulizia file; il flusso manutenzione resta identico)
- Create: `backend/purchaseorders/api_report_requests.py` (`PoReportRequestViewSet`), registrazione in `backend/config/urls.py` come `po-report-requests`, segmento in `core/modules.py`
- Test: `backend/purchaseorders/tests/test_po_signed_report.py`

**Interfaces:**
- `GET /api/po-report-requests/mine/` → richieste aperte di `request.user`; `GET /api/po-report-requests/<id>/` (solo `assigned_to == request.user` e `status=open`, superuser sempre; altrimenti 404) con **solo**: `id, po_number (purchase_order), customer_name, customer_address, description, requested_at, requested_by_name, kind, assets` (`assets`: `[{label}]` inventari e device **seguiti** del cliente del PO; vuoto se il PO ha solo il segnaposto). Permessi: `IsAuthenticated, IsInternalOrPortalDedicatedApp`, nessun permesso PO/manutenzione.
- `POST /api/po-report-requests/<id>/signed-report/`: corpo = campi del modulo di oggi (senza `result`, `plan`, `inventory`, `device`, `tech`, `performed_at`) + `device_text` (obbligatorio, max 255) + `performed_at` (data, default oggi). Crea `MaintenanceReport(purchase_order=…)` con istantanea: `customer_name` (cliente o segnaposto), `customer_address` (sito del PO se c'è, altrimenti vuoto), `device_text`, `tech_name` = nome completo dell'utente; numero da `allocate_number` condiviso; PDF in `report.pdf_file`; `mark_done`. Stesso `client_uuid` dello stesso utente → 200 col rapportino esistente; richiesta già fatta con altro uuid → 409. Risposta `{id, company, company_label, number, pdf_url}` dove `pdf_url = /api/po-report-requests/<id>/pdf/` (`GET`, solo l'assegnatario, utile subito dopo la firma).

- [ ] **Step 1: Test che falliscono**: assegnatario vede la sua richiesta con esattamente quei campi (asserire l'insieme delle chiavi); un altro utente / richiesta annullata / fatta → 404; nessun permesso PO richiesto; firma crea rapportino con numero condiviso con la manutenzione (alternare un rapportino di manutenzione e uno su PO: numeri consecutivi), PDF con il segnaposto del cliente se manca l'anagrafica, richiesta `done`, notifica a chi ha richiesto; idempotenza e 409 come da Interfaces; modulo PO spento → 404 per i non superuser; il flusso firmato di manutenzione esistente resta verde.
- [ ] **Step 2–4:** FAIL → implementare → PASS + tutto `pytest -q`.
- [ ] **Step 5:** Commit `feat(po): rapportino firmato dal tecnico su un PO`.

### Task 6: Pagina del telefono, ingresso PO

**Files:**
- Modify: `frontend/src/pages/m/MaintenanceReportMobile.tsx`, `frontend/src/pages/m/mobileRoutes.tsx`, `frontend/src/features/maintenance/mobile/steps/StepPick.tsx` (sezione «Richieste per te»), `StepIntervention.tsx` (variante PO: niente esito né tecnico dall'elenco, campo «Apparecchio» obbligatorio con scelta da `assets`), `reportDraft.ts` (bozza PO con chiave `archie.mreport.po.<requestId>` e `toPoPayload`), `frontend/src/App.tsx`/gating della route, `frontend/src/modules/moduleRegistry.ts`
- Test: `frontend/src/pages/m/MaintenanceReportMobile.po.test.tsx`, `reportDraft.test.ts` (estendere)

**Interfaces:**
- Route `/m/rapportino/po/:requestId`. Gating: login + barriera Archie + modulo PO acceso (non serve `maintenance.add_maintenanceevent`). `/m/rapportino` resta accessibile anche a chi ha solo richieste PO: senza permessi di manutenzione mostra solo «Richieste per te» (niente elenco scadenze, niente 403).
- Precompilati PO: `request_text` = descrizione, `request_date` = data richiesta, `intervention_type` = `contract` se `kind == "ordinario"`, `out_of_warranty` se `"extra"`; luogo `on_site`; intestazione ultima usata.
- Dopo l'invio: «Rapportino n. N salvato» + «Apri il PDF» (`pdf_url`).

- [ ] **Step 1: Test che falliscono**: utente senza permessi di manutenzione apre `/m/rapportino` e vede solo «Richieste per te»; da una richiesta il flusso arriva al riepilogo senza esito/tecnico; «Apparecchio» vuoto blocca «Avanti»; scegliere un asset riempie il testo; l'invio chiama `/po-report-requests/<id>/signed-report/` con `device_text` e senza `plan`/`result`; la bozza PO è separata da quella delle scadenze.
- [ ] **Step 2–4:** FAIL → implementare → PASS; poi i quattro comandi frontend uno alla volta.
- [ ] **Step 5:** Commit `feat(po): rapportino del PO dal telefono`.

### Task 7: Pagina PO — colonna e riquadro del rapportino, CHANGELOG

**Files:**
- Modify: `frontend/src/pages/PurchaseOrders.tsx` (colonna «Rapportino»: «Firmato n. N», «Richiesto · <nome>», vuoto; filtro `report`), `frontend/src/features/purchaseorders/PurchaseOrderDetailCard.tsx` (riquadro «Rapporto d'intervento»: stato, chi/quando/a chi, «Richiedi rapporto d'intervento», «Annulla la richiesta», anteprima/apertura PDF, «Sposta nel Cestino» / «Ripristina»; pulsante disabilitato con spiegazione se manca «Seguito da»), `CHANGELOG.md`
- Test: `PurchaseOrderDetailCard.test.tsx` (estendere)

- [ ] **Step 1: Test che falliscono**: senza «Seguito da» il pulsante è disabilitato con «Prima scegli chi segue il PO»; «Richiedi…» chiama `request-report/` e mostra «Richiesto · Mario Rossi»; con firmato mostra «Firmato · Biotron n. 12» e il PDF, niente «Richiedi»; senza permesso di modifica nessuna azione.
- [ ] **Step 2–4:** FAIL → implementare → PASS; comandi frontend uno alla volta.
- [ ] **Step 5:** CHANGELOG (`### Added`: area sui PO + permesso, colonna e riquadro, richiesta e notifiche, rapportino su PO dal telefono con numerazione condivisa, API `po-report-requests`, migrazioni). Commit `feat(po): rapportino nella pagina Purchase Order`.

### Task 8: Verifica e pubblicazione

- [ ] Backend: `check`, `makemigrations --check --dry-run`, `pytest -q`, mypy (36 errori preesistenti in file non toccati: nessuno nuovo).
- [ ] Frontend: i quattro comandi, uno alla volta.
- [ ] `up -d --build backend cron frontend`, poi `exec backend python manage.py migrate`.
- [ ] Browser (utente dev `claude-verifica`, password in scratchpad `verifica_pw.txt`; per il tecnico creare un utente dev non superuser con solo `core.access_archie`, d'accordo con Fede che ha autorizzato utenti di prova): PO con area → richiesta → notifica al tecnico → telefono (viewport iPhone) → firma → PDF; l'ufficio vede «Firmato n. N»; il tecnico riceve 404 su `/api/purchase-order-entries/`.
