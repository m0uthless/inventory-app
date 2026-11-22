# Manutenzione dei device — piano di lavoro

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** piani, scadenze, rapportini, notifiche e riepiloghi di manutenzione anche per i device seguiti, con l'interruttore IT Asset | Device nelle pagine Manutenzione e la card Manutenzione nella finestra del device.

**Architecture:** stesse tabelle della manutenzione di oggi: `MaintenancePlan.target` (`inventory`/`device`), membri dei piani Device in `MaintenancePlanDevice`, `MaintenanceEvent` con `inventory` *oppure* `device`. `_todo_rows` produce anche le righe device; le API accettano `?target=`. Il frontend passa `target` dal nuovo interruttore.

**Tech Stack:** Django 5 + DRF (pytest su SQLite in-memory via `conftest.py`), React 19 + TS + MUI v7, vitest.

**Spec:** `docs/superpowers/specs/2026-11-22-device-maintenance-design.md` · Anteprima: `design-previews/mtd-base.html` (variante A).

## Global Constraints

- Interfaccia e testi solo in **italiano**; parole fisse: «IT Asset», «Device», «Cosa copre», «Inventari per tipo», «Scelti uno per uno», «Aggiungi device», «Manutenzione».
- Un device conta solo se **seguito**: `vendor in vendor_list()` e `deleted_at is null`, e `device.customer_id == plan.customer_id`. Lo stato del device non filtra.
- **I device non hanno issue**: nessuna proposta di issue per i KO sui device.
- `target` si sceglie solo in creazione; in update → 400.
- Ogni vista con `permission_classes` proprie include `IsInternalOrPortalDedicatedApp`; nuovi segmenti API registrati nel modulo `maintenance` di `core/modules.py`.
- Mai modificare migrazioni già applicate; migrazioni nuove in `backend/maintenance/migrations/`.
- `?target=` assente = `inventory` (client di oggi invariati); `target=all` solo su `todo-stats` (Dashboard).
- Test backend sul working tree: `docker compose -f docker-compose.yml -f docker-compose.dev.yml run --rm --no-deps -v ./backend:/app --entrypoint "" backend pytest <path> -q` (abbreviato più sotto in **`PYTEST`**).
- Utenti di test interni con `core.testing.make_archie_user()`; vendor in elenco con `set_settings({"general.vendors": "Biotron"})`.
- Commit su `develop`, messaggi in italiano stile `feat(maintenance): …`, con la riga `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Device che perde il vendor** dopo essere entrato in un piano → sparisce da `todo`, `todo-stats`, `plan-stats` (`covered_count`), job ed eventi elencati; ricompare se torna il vendor. Test in Task 3 e Task 4.
2. **Rapportino con `device` di un altro cliente o non membro del piano** → 400, nessun evento creato. Test in Task 1.
3. **Piano Device con `inventory_types` nel payload**, o piano Inventari senza tipi → 400. Test in Task 1.
4. **Chiavi delle notifiche in-app**: una riga device e una riga inventario con lo stesso id numerico non devono collidere (`"{plan}:d{device}"` vs `"{plan}:{inventory}"`). Test in Task 5.
5. **Device con rapportini eliminato dal cestino** → purge bloccato con «rapportini manutenzione». Test in Task 5.

---

### Task 1: Modello, migrazione e validazioni

**Files:**
- Modify: `backend/maintenance/models.py` (`MaintenancePlan`, `MaintenanceEvent`, nuovo `MaintenancePlanDevice`, `PlanTarget`)
- Create: `backend/maintenance/migrations/00xx_device_maintenance.py` (con `makemigrations maintenance`)
- Modify: `backend/maintenance/api/plans.py` (serializer del piano: `target`), `backend/maintenance/api/events.py` (serializer: `device`)
- Create: `backend/device/visibility.py`
- Test: `backend/maintenance/tests/test_device_maintenance.py`

**Interfaces:**
- Produces:
  - `class PlanTarget(models.TextChoices): INVENTORY = "inventory", "Inventari"; DEVICE = "device", "Device"`
  - `MaintenancePlan.target = CharField(max_length=16, choices=PlanTarget.choices, default="inventory")`; `inventory_types` con `blank=True`.
  - `MaintenancePlanDevice(TimeStampedModel)`: `plan` FK CASCADE `related_name="plan_devices"`, `device` FK `device.Device` CASCADE `related_name="maintenance_memberships"`, `due_date_override` DateField null, `notes` TextField null; `UniqueConstraint(fields=["plan","device"], condition=Q(deleted_at__isnull=True), name="ux_plan_device_active")`; property `effective_due_date`.
  - `MaintenanceEvent.inventory` null=True blank=True; `MaintenanceEvent.device` FK `device.Device` PROTECT null `related_name="maintenance_events"`; `CheckConstraint(check=Q(inventory__isnull=False, device__isnull=True) | Q(inventory__isnull=True, device__isnull=False), name="ck_maint_event_one_target")`.
  - `device/visibility.py`: `followed_devices(qs=None) -> QuerySet[Device]` (vendor in `vendor_list()`, non eliminati) e `is_followed(device) -> bool`.
  - Serializer evento: campi `device`, `device_label` (`f"{type.name} {manufacturer.name} {model}"` senza parti vuote), `device_serial`.

- [ ] **Step 1: Scrivi i test che falliscono** in `test_device_maintenance.py` con una fixture `world` (cliente, sito, `DeviceType`, `DeviceStatus`, device `seguito` con vendor «Biotron», device `altro` con vendor «», device `estraneo` di un altro cliente; `set_settings({"general.vendors": "Biotron"})`; superuser `APIClient`):
  - `test_device_plan_rejects_inventory_types`: POST `/api/maintenance-plans/` con `target="device"` e `inventory_types=[id]` → 400 con chiave `inventory_types`.
  - `test_inventory_plan_requires_types`: `target="inventory"` senza tipi → 400.
  - `test_target_is_immutable`: PATCH `target="inventory"` su un piano device → 400 con chiave `target`.
  - `test_event_requires_exactly_one_target`: POST evento con `inventory` e `device` insieme → 400; nessuno dei due → 400.
  - `test_event_device_must_be_plan_member`: device seguito ma non membro → 400 `device`; device `estraneo` → 400; device membro → 201 e `device_label` valorizzato.
  - `test_event_target_must_match_plan`: `inventory` su piano device → 400.
- [ ] **Step 2:** `PYTEST maintenance/tests/test_device_maintenance.py` → FAIL (campi mancanti).
- [ ] **Step 3: Implementa modello e `device/visibility.py`**, poi `makemigrations maintenance` (run con `-v ./backend:/app`); controlla che la migrazione contenga AddField `target` (default inventory), AlterField `inventory_types`, AlterField `MaintenanceEvent.inventory`, AddField `device`, CreateModel, constraint.
- [ ] **Step 4: Validazioni nei serializer**: piano (`target` solo in create, regole tipi); evento (uno solo dei due, coerenza col `target` del piano, device seguito + stesso cliente + membro attivo `MaintenancePlanDevice`).
- [ ] **Step 5:** `PYTEST maintenance/` → tutto PASS (anche i test esistenti).
- [ ] **Step 6: Commit** `feat(maintenance): piani e rapportini sui device (modello e validazioni)`.

### Task 2: API `maintenance-plan-devices`

**Files:**
- Create: `backend/maintenance/api/plan_devices.py`
- Modify: `backend/maintenance/api/__init__.py`, `backend/config/urls.py` (dopo `maintenance-plan-inventories`), `backend/core/modules.py` (segmento `maintenance-plan-devices` nel modulo `maintenance`)
- Test: `backend/maintenance/tests/test_plan_devices.py`

**Interfaces:**
- Consumes: `MaintenancePlanDevice`, `followed_devices()`, `can_edit_plan()` / `visible_plans_q()` già usati in `plans.py`.
- Produces: `/api/maintenance-plan-devices/` — list (filtro `?plan=`), create `{plan, device, due_date_override?, notes?}`, PATCH `due_date_override`, DELETE (soft delete), `POST {id}/reset-override/`. Campi in lettura: `device_label`, `device_serial`, `reparto`, `room`, `site_id`, `site_name`, `customer_id`, `plan_next_due_date`, `effective_due_date`. La lista mostra solo i device seguiti.

- [ ] **Step 1: Test che falliscono**:
  - `test_add_followed_device`: create → 201; ripetuto → 400 (unicità sui record attivi).
  - `test_reject_unfollowed_or_foreign_device`: device senza vendor → 400 `device`; device di altro cliente → 400.
  - `test_reject_on_inventory_plan`: create su piano `target=inventory` → 400 `plan`.
  - `test_area_rules`: utente `make_archie_user` con `maintenance.change_maintenanceplan` ma area diversa dal piano → 403 su create (come `plan_inventories`).
  - `test_list_hides_unfollowed`: membro il cui vendor viene svuotato → non in lista.
  - `test_override_and_reset`: PATCH `due_date_override` → `effective_due_date` cambia; `reset-override` → torna la data del piano.
- [ ] **Step 2:** `PYTEST maintenance/tests/test_plan_devices.py` → FAIL (404).
- [ ] **Step 3: Implementa** ricalcando `plan_inventories.py` (stessi mixin, permessi, controllo d'area in `perform_create/update/destroy`, `validators = []` + unicità manuale), senza l'azione `sync`.
- [ ] **Step 4:** `PYTEST maintenance/` → PASS.
- [ ] **Step 5: Commit** `feat(maintenance): API dei device di un piano`.

### Task 3: Scadenze dei device (`todo`, `todo-stats`, `plan-stats`, elenco piani)

**Files:**
- Modify: `backend/maintenance/api/plans.py` (`_todo_rows`, `todo`, `todo_stats`, `plan_stats`, `get_queryset`, `get_covered_count`/`_compute_covered_count_map`, `todo_rows_for_jobs`)
- Test: `backend/maintenance/tests/test_todo_devices.py`

**Interfaces:**
- Consumes: `MaintenancePlanDevice`, `followed_devices()`.
- Produces:
  - `_todo_rows(request, target: str = "inventory")` con `target in {"inventory","device","all"}`; ogni riga ha `"target"`. Righe device: `device_id`, `device_label`, `serial_number`, `reparto`, `room`, `type_label` (nome del tipo device), `plan_device_id`, più i campi comuni di oggi (`plan_*`, `customer_*`, `site_*`, `next_due_date`, `due_date_override`, `plan_next_due_date`, schedule, `last_result`, `last_date`); `inventory_id` assente.
  - `?target=` su `todo`, `todo-stats` (anche `all`), `plan-stats`, `GET /maintenance-plans/` (filtro). `todo-stats` aggiunge `other_overdue: int` (scadute dell'altro lato; 0 con `all`).
  - `todo_rows_for_jobs()` → righe di entrambi i lati (`target="all"`).
  - Ricerca `todo` (`?search=`) anche su `device_label` e `serial_number`.

- [ ] **Step 1: Test che falliscono** (fixture: piano device semestrale con due membri seguiti A, B e un piano inventari come in `test_todo.py`):
  - `test_device_rows_only_with_target`: `todo` senza parametro → solo righe inventario; `?target=device` → A e B con `target == "device"` e `serial_number`.
  - `test_device_override_and_done_cycle`: override su A → `next_due_date` = override; evento `ok` su B nel ciclo → B esce; evento `partial` → resta con `last_result == "partial"`.
  - `test_unfollowed_device_disappears`: svuota il vendor di A → sparisce da `todo`, `todo-stats.total` e `covered_count` del piano; rimesso → ricompare.
  - `test_other_overdue`: piano device scaduto, `todo-stats?target=inventory` → `other_overdue == 2`.
  - `test_jobs_see_both_targets`: `todo_rows_for_jobs()` contiene righe di entrambi i `target`.
  - `test_plans_list_filter_target`: `GET /maintenance-plans/?target=device` → solo piani device.
- [ ] **Step 2:** `PYTEST maintenance/tests/test_todo_devices.py` → FAIL.
- [ ] **Step 3: Implementa**: in `_todo_rows` filtra `plans` per `target`; per i piani device carica i membri attivi con `select_related("device__site","device__type","device__manufacturer")` filtrando `device__in=followed_devices()` e `device__customer_id=F("plan__customer_id")`; ciclo corrente/esclusi/ultima esecuzione come oggi con la coppia `(plan_id, ("d", device_id))`. Il filtro `?site=` vale anche per i device. `covered_count` per i piani device = membri seguiti.
- [ ] **Step 4:** `PYTEST maintenance/` → PASS (compresi `test_todo.py`, `test_plan_list_no_n1.py`: niente query N+1 per i piani device).
- [ ] **Step 5: Commit** `feat(maintenance): scadenze e indicatori dei device`.

### Task 4: Rapportini dei device (API eventi)

**Files:**
- Modify: `backend/maintenance/api/events.py`
- Test: `backend/maintenance/tests/test_events_devices.py`

**Interfaces:**
- Produces: filtri `?device=`, `?target=inventory|device` (default: tutti, come oggi); `search_fields` + `device__serial_number`, `device__model`; `customer_name/site_name/site_id` ricavati anche dal device; in `get_queryset` gli eventi di device non seguiti sono esclusi.

- [ ] **Step 1: Test che falliscono**: `test_events_filter_target` (`?target=device` solo eventi device); `test_events_hide_unfollowed_device` (vendor svuotato → evento non in lista, ritorna col vendor); `test_event_site_from_device` (`site_name` = sito del device); `test_register_device_event_advances_plan` (POST `ok` su membro → `next_due_date` del piano avanza come per gli inventari).
- [ ] **Step 2:** `PYTEST maintenance/tests/test_events_devices.py` → FAIL.
- [ ] **Step 3: Implementa** (nessun cambio a `_recalculate_plan_due_date`).
- [ ] **Step 4:** `PYTEST maintenance/` → PASS.
- [ ] **Step 5: Commit** `feat(maintenance): rapportini dei device`.

### Task 5: Job, email e cestino

**Files:**
- Modify: `backend/notifications/management/commands/refresh_notifications.py` (~righe 90-110), `backend/notifications/maintenance_office.py` (righe ~32 e ~60), `backend/core/purge_policy.py` (blocco per `Device`)
- Test: `backend/notifications/tests/test_maintenance_devices.py`, `backend/maintenance/tests/test_purge_policy.py` (nuovo caso)

**Interfaces:**
- Consumes: righe di `todo_rows_for_jobs()` con `target`, `device_id`, `device_label`, `serial_number`.
- Produces: `row_key(row) -> str` in `maintenance/api/plans.py` = `f"{plan_id}:d{device_id}"` per i device, `f"{plan_id}:{inventory_id}"` per gli inventari; usato da entrambi i job. Titolo riga device: `f"{device_label} · SN {serial_number}"` (senza «· SN» se il seriale è vuoto).

- [ ] **Step 1: Test che falliscono**: `test_refresh_creates_device_notification` (scadenza device entro 30 giorni → notifica `maintenance_due` con `source_key` `"{p}:d{d}"` e titolo col seriale; inventario con lo stesso id numerico → chiave diversa, due notifiche); `test_office_digest_includes_devices` (la riga del device compare nell'email); `test_device_with_events_not_purgeable` (device eliminato con un evento → blocker «rapportini manutenzione»).
- [ ] **Step 2:** esegui i test → FAIL.
- [ ] **Step 3: Implementa** `row_key` e usalo nei due job; aggiungi `Device` in `purge_policy` come per gli inventari (`maintenance_events`).
- [ ] **Step 4:** `PYTEST` sulle cartelle `maintenance/`, `notifications/`, `core/`, `device/` → PASS; poi `python manage.py check` e `makemigrations --check --dry-run` → nessuna migrazione mancante.
- [ ] **Step 5: Commit** `feat(maintenance): notifiche, riepilogo e cestino per i device`.

### Task 6: Frontend — tipi, interruttore e pagine Scadenze / Piani / Rapportini

**Files:**
- Modify: `frontend/src/api/generated.ts` (rigenerato), `frontend/src/pages/maintenanceTypes.ts`, `frontend/src/features/maintenance/mtModel.ts`
- Create: `frontend/src/features/maintenance/MtTargetSwitch.tsx` (+ `MtTargetSwitch.test.tsx`)
- Modify: `frontend/src/pages/Maintenance.tsx`, `frontend/src/pages/MaintenancePlans.tsx`, `frontend/src/pages/Rapportini.tsx`, `frontend/src/features/maintenance/MaintenanceCalendar.tsx`, `MaintenanceKpis.tsx`

**Interfaces:**
- Produces:
  - `type MtTarget = 'inventory' | 'device'`; `TodoRow` con `target: MtTarget` e campi device facoltativi (`device_id`, `device_label`, `serial_number`, `reparto`, `room`, `plan_device_id`), `inventory_id` facoltativo; `EventRow` con `device?`, `device_label?`, `device_serial?`; `TodoStats.other_overdue: number`.
  - `rowKey(r: TodoRow): string` in `mtModel.ts` (stessa regola di `row_key` del backend) — sostituisce le chiavi basate su `inventory_id`.
  - `useMtTarget(): [MtTarget, (t: MtTarget) => void]` in `MtTargetSwitch.tsx`, ricordato in `localStorage` con chiave `archie-maintenance-target` (try/catch come `SiteRepository.tsx`); il lato Device c'è solo con `device.view_device`.
  - `<MtTargetSwitch value onChange otherOverdue />`: segmentato «IT Asset» (icona `server`) | «Device» (icona `activity`), stile `segSx` del Site Repository; sul lato non scelto, se `otherOverdue > 0`, numero rosso con `aria-label="N scadute"`.

- [ ] **Step 1:** rigenera il client (`spectacular --file /tmp/schema.yml`, `docker compose cp`, `OPENAPI_URL=<file> npm run gen:api`, prettier).
- [ ] **Step 2: Test che falliscono** `MtTargetSwitch.test.tsx`: mostra il numero solo sul lato non scelto; clic su «Device» chiama `onChange('device')`; `useMtTarget` legge e scrive `archie-maintenance-target`.
- [ ] **Step 3:** `npx vitest run src/features/maintenance` → FAIL.
- [ ] **Step 4: Implementa** lo switch e collegalo nella testata delle tre pagine accanto a `SectionNav`; tutte le chiamate a `todo`, `todo-stats`, `plan-stats`, `/maintenance-plans/`, `/maintenance-events/` passano `target`; colonna «Inventario» → «Device» con nome e `SN … · Reparto › Sala` (seriale in mono, il resto no); calendario ed export seguono il lato; segnaposto di ricerca «Cerca device, seriale, cliente, piano…» lato Device.
- [ ] **Step 5:** `npx vitest run` → tutti PASS (baseline 438 + nuovi).
- [ ] **Step 6: Commit** `feat(maintenance): interruttore IT Asset | Device nelle pagine Manutenzione`.

### Task 7: Frontend — piano Device (dialogo e finestra del piano)

**Files:**
- Modify: `frontend/src/features/maintenance/PlanDialog.tsx`, `frontend/src/features/maintenance/PlanDetailCard.tsx`
- Create: `frontend/src/features/maintenance/PlanDevicePicker.tsx` (+ test)
- Test: `frontend/src/features/maintenance/PlanDialog.test.tsx`

**Interfaces:**
- Consumes: `/api/devices/?customer=&page_size=500` (solo seguiti in Archie), `/api/maintenance-plan-devices/`.
- Produces: `<PlanDevicePicker customerId value onChange />` — elenco per sito con ricerca (tipo, modello, seriale, reparto), «Scegli tutti / Togli tutti», etichetta «già in N piani» / «senza piano» (dai membri di `maintenance-plan-devices` del cliente).

- [ ] **Step 1: Test che falliscono**: `PlanDialog` in creazione mostra «Cosa copre» con «IT Asset · Inventari per tipo» e «Device · Scelti uno per uno»; con Device non mostra i tipi e «Crea piano» resta disabilitato finché non c'è almeno un device; al salvataggio fa POST del piano con `target: 'device'` e poi un POST `maintenance-plan-devices` per ogni device; in modifica la scelta non c'è. Riga «N interventi l'anno per ogni device» (6 mesi → 2).
- [ ] **Step 2:** `npx vitest run src/features/maintenance` → FAIL.
- [ ] **Step 3: Implementa** come nell'anteprima (`mtd-base.html`, `paintNp`); in `PlanDetailCard` per i piani device la scheda «Device» (lista membri da `maintenance-plan-devices`, «Aggiungi device» con il picker, rimozione con conferma) e «Copre: N device scelti uno per uno».
- [ ] **Step 4:** `npx vitest run` → PASS.
- [ ] **Step 5: Commit** `feat(maintenance): nuovo piano per device e device del piano`.

### Task 8: Frontend — scadenza, rapportino e dettagli per i device

**Files:**
- Modify: `frontend/src/features/maintenance/TodoDetailCard.tsx`, `EventDetailCard.tsx`, `RapportinoDialog.tsx`
- Test: `frontend/src/features/maintenance/RapportinoDialog.test.tsx` (nuovo)

**Interfaces:**
- Consumes: `rowKey`, `TodoRow.target`, `/api/maintenance-plan-devices/{plan_device_id}/` e `/reset-override/`.

- [ ] **Step 1: Test che falliscono**: con righe device il `FormData` contiene `device` e non `inventory`; con esito KO non compare «Apri una issue» e non parte nessun POST a `/issues/`; con righe inventario resta tutto com'è.
- [ ] **Step 2:** `npx vitest run src/features/maintenance` → FAIL.
- [ ] **Step 3: Implementa**: `TodoDetailCard` per i device: sezione «Device» (produttore e modello, seriale, sito › reparto › sala, link «Apri la scheda del device» che apre `DeviceDetailModal`), storico con `?device=`, «Modifica scadenza» su `maintenance-plan-devices`; `EventDetailCard` riga «Device» con seriale.
- [ ] **Step 4:** `npx vitest run` → PASS.
- [ ] **Step 5: Commit** `feat(maintenance): scadenze e rapportini dei device nelle finestre`.

### Task 9: Card Manutenzione nel device, Dashboard, rilascio in dev

**Files:**
- Create: `frontend/src/features/devices/DeviceMaintenanceCard.tsx`
- Modify: `frontend/src/features/devices/DeviceDetailModal.tsx` (sezione tra «Contratti» e «Dove si trova»), `DeviceDetailModal.test.tsx`, `frontend/src/features/dashboard/widgets/MaintenanceWidget.tsx`, `frontend/src/features/dashboard/weather.ts`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `/api/maintenance-plans/todo/?target=device&device=<id>` (aggiungi il filtro `device` a `_todo_rows` in questo task, con test in `test_todo_devices.py`), `/api/maintenance-events/?device=<id>&page_size=1`.
- Produces: `<DeviceMaintenanceCard deviceId />` — `RecordSection` «Manutenzione» con conteggio dei piani: per ogni piano titolo, cadenza, prossima scadenza (stato scaduta / entro 30 giorni), ultimo rapportino con esito e data; vuoto: «Nessun piano di manutenzione.»; visibile solo con `maintenance.view_maintenanceplan` e modulo Manutenzione acceso.

- [ ] **Step 1: Test che falliscono**: `test_todo_filter_device` (backend); in `DeviceDetailModal.test.tsx` la sezione «Manutenzione» mostra piano e prossima scadenza dai dati simulati e il testo vuoto senza piani.
- [ ] **Step 2:** esegui → FAIL.
- [ ] **Step 3: Implementa**; widget e `weather.ts` chiamano `todo-stats?target=all` e `todo?target=all`.
- [ ] **Step 4: Catena di verifica completa**: backend `PYTEST` (tutto), `manage.py check`, `makemigrations --check --dry-run`; `frontend/`: `tsc -b --force`, `npm run build`, `npm run lint` (≤ 4 warning, 0 errori), `npx vitest run` (tutti PASS); `frontend-portal/`: `tsc -b --force` e `npm run build` (i tipi condivisi non devono rompersi).
- [ ] **Step 5:** voce `### Added` sotto `## [Unreleased]` in `CHANGELOG.md` (piani di manutenzione sui device, interruttore IT Asset | Device, card Manutenzione nel device); rebuild dello stack dev (`up -d --build backend cron frontend`) e `migrate` in dev; prova nel browser: piano Device su uno dei device di test (id 18–27), rapportino, scadenza nella card del device.
- [ ] **Step 6: Commit** `feat(device): card Manutenzione nella finestra del device` (e changelog).
