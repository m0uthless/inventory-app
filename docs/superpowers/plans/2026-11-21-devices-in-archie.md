# Device in Archie (fase 1) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** i device con un vendor dell'elenco «Vendor» vivono in Archie (pagina, finestra, creazione, contratti); il vendor si assegna dall'admin Django.

**Architecture:** campo `Device.vendor` (testo). Un helper `is_archie_context(request)` distingue Archie dal Portal dall'ambito di sessione; in contesto Archie i viewset dei device filtrano `vendor ∈ vendor_list()`, il serializer accetta solo i campi scrivibili da Archie e richiede il vendor; in contesto Portal il vendor non esiste. Admin Django con vendor modificabile e Audit. Frontend: pagina `/devices`, finestra `DeviceDetailModal`, `DeviceDialog` aggiornato.

**Tech Stack:** Django 5 + DRF, pytest; React 19 + TS + MUI v7, vitest.

**Spec:** `docs/superpowers/specs/2026-11-21-devices-in-archie-design.md`

## Global Constraints

- Ramo `develop`; test backend sul working tree: `docker compose -f docker-compose.yml -f docker-compose.dev.yml run --rm --no-deps -v ./backend:/app --entrypoint "" backend pytest -q <path>` (sotto `PYTEST <path>`).
- Contesto Archie = utente con accesso Archie (`_can_access_archie` o superuser) **e** sessione con `ambito != "portal"`. Utente Portal puro: mai contesto Archie.
- Elenco vendor: `core.app_settings.vendor_list()`.
- Campi scrivibili da Archie: `customer` (solo creazione), `site`, `type`, `status`, `manufacturer`, `model`, `serial_number`, `note`, `vendor`, `reparto`, `room`, `location`. Solo Portal (ignorati da Archie): `inventario`, `ip`, `aetitle`, `vlan`, `wifi`, `rispacs`, `dose`.
- Messaggi esatti: «Scegli il vendor.», «Scegli un vendor dall'elenco.», «Esiste già un device con questo seriale: se è un device del Portal non ancora seguito, assegnagli il vendor dall'admin.»
- Testi solo in italiano; colori da `useTheme()`; nuovi endpoint/azioni con `IsInternalOrPortalDedicatedApp` o equivalente.
- CHANGELOG sotto `## [Unreleased]`, intestazioni inglesi.

## Review Focus

1. Superuser che lavora dal Portal (`ambito="portal"`): vede tutti i device del cliente, senza `vendor` nelle risposte → test in Task 1.
2. Device non seguito aperto da Archie per id (dettaglio, PATCH, restore, WiFi, RIS/PACS) → 404 → test in Task 1.
3. Archie che invia `ip`/`vlan`/`inventario` in PATCH: valori del Portal invariati → test in Task 2.
4. Portal che invia `vendor`: ignorato, il device resta seguito → test in Task 2.
5. Contratto che rimanda i suoi `devices` dopo che uno ha perso il vendor: salvataggio riuscito → test in Task 3.

---

### Task 1: Vendor sul device e regola di visibilità

**Files:**
- Create: `backend/device/migrations/0011_device_vendor.py`
- Modify: `backend/device/models.py` (campo), `backend/portal/permissions.py` (helper), `backend/device/api.py` (`DeviceViewSet`, `DeviceWifiViewSet`, `DeviceRispacsViewSet` `get_queryset`; `DeviceListSerializer`, `DeviceDetailSerializer` campo `vendor`; `filterset_fields`, `ordering_fields`)
- Test: `backend/device/tests/test_device_vendor.py` (nuovo)

**Interfaces:**
- Produces: `Device.vendor: CharField(max_length=64, blank=True, default="")`; `portal.permissions.is_archie_context(request) -> bool`; `device.api.archie_visible(qs, request, prefix="") -> QuerySet` (in contesto Archie aggiunge `{prefix}vendor__in=vendor_list()`); campo `vendor` nelle risposte solo in contesto Archie.

- [ ] **Step 1: test che falliscono** (`test_device_vendor.py`, helper come in `test_archie_base_fields.py`; sessione Portal con `session["ambito"]="portal"` come in `contracts/tests/test_api.py::test_portal_user_forbidden`):
  - `test_archie_lists_only_followed` → device A `vendor="Philips"`, B `vendor=""`, C `vendor="Acme"`: GET `/api/devices/` da utente interno con `view_device` → solo A.
  - `test_archie_detail_unfollowed_404` → GET/PATCH/DELETE di B → 404; `POST /api/devices/<B>/restore/` dopo soft delete → 404.
  - `test_removed_vendor_hides_device` → `set_settings({"general.vendors": "Biotron"})` → A sparisce.
  - `test_portal_sees_all_without_vendor_key` → utente Portal del cliente: tutti e tre, nessuna chiave `vendor` in lista e dettaglio.
  - `test_superuser_in_portal_ambito_sees_all` → superuser con `ambito="portal"`: tutti e tre, senza `vendor`.
  - `test_archie_payload_has_vendor_and_filters` → `?vendor=Philips` filtra, `?ordering=vendor` ordina, A ha `vendor == "Philips"`.
  - `test_wifi_and_rispacs_of_unfollowed_hidden` → `DeviceWifi`/`DeviceRispacs` di B non compaiono in `/api/device-wifi/` e `/api/device-rispacs/`  da Archie; compaiono dal Portal.
- [ ] **Step 2:** `PYTEST device/tests/test_device_vendor.py` → falliscono.
- [ ] **Step 3:** migrazione `AddField`; `is_archie_context` (riusa `_can_access_archie` e `SESSION_AMBITO_KEY`; superuser incluso; `ambito == "portal"` → False); `archie_visible` applicato nei tre `get_queryset` (prefisso `device__` per WiFi e RIS/PACS); `vendor` in `fields` dei due serializer, tolto in `to_representation` fuori dal contesto Archie; `"vendor"` in `filterset_fields` e `ordering_fields`.
- [ ] **Step 4:** `PYTEST device/ portal/ vlan/` → verdi (aggiornare i test esistenti di lettura da Archie dando `vendor` in elenco ai device che devono vedere).
- [ ] **Step 5:** commit `feat(device): vendor sul device e solo i device seguiti in Archie`.

### Task 2: Scritture da Archie e dal Portal

**Files:**
- Modify: `backend/device/api.py` (`DeviceDetailSerializer.validate`, messaggio seriale in `validate` e in `constraint_map` di `create`/`update`)
- Test: `backend/device/tests/test_device_vendor.py`, `backend/device/tests/test_archie_base_fields.py`

**Interfaces:**
- Consumes: `is_archie_context`, `vendor_list` (Task 1).
- Produces: costante `PORTAL_ONLY_FIELDS = ("inventario", "ip", "aetitle", "vlan", "wifi", "rispacs", "dose")` in `device/api.py`.

- [ ] **Step 1: test che falliscono:**
  - `test_archie_create_requires_vendor` → POST senza `vendor` → 400 `{"vendor": ["Scegli il vendor."]}`; con `"Acme"` → `["Scegli un vendor dall'elenco."]`; con `"Philips"` → 201.
  - `test_archie_create_for_customer_without_portal` → cliente senza `PortalUserProfile`, POST completo → 201 e poi visibile in lista.
  - `test_archie_update_vendor_must_be_listed` → PATCH `vendor="Acme"` → 400; `vendor=""` → 400 «Scegli il vendor.»; `vendor="Biotron"` → 200.
  - `test_archie_ignores_portal_only_fields` → device con `ip="10.0.0.5"`, `vlan=True`, `inventario="INV-1"`; PATCH da Archie con `ip="10.0.0.9"`, `vlan=False`, `inventario="X"`, `reparto="Radiologia"` → 200, ip/vlan/inventario invariati, reparto aggiornato.
  - `test_archie_writes_location_fields` → PATCH `room`, `location` → salvati.
  - `test_portal_cannot_write_vendor` → PATCH dal Portal con `vendor=""` → 200 e `vendor` invariato nel DB; POST dal Portal con `vendor="Philips"` → device creato con `vendor == ""`.
  - `test_archie_duplicate_serial_message` → device del Portal non seguito con seriale `S1`; POST da Archie con `S1` → 400 con il messaggio esatto dei Global Constraints; dal Portal il messaggio resta «Serial number già presente su un device attivo.»
- [ ] **Step 2:** `PYTEST device/tests/test_device_vendor.py` → falliscono.
- [ ] **Step 3:** in `validate` (con `request = self.context.get("request")`): contesto Archie → `attrs.pop` dei `PORTAL_ONLY_FIELDS`; vendor obbligatorio in creazione, se presente deve essere in `vendor_list()`; contesto Portal → `attrs.pop("vendor", None)`; messaggio del seriale scelto in base al contesto (anche nel mapping degli `IntegrityError`).
- [ ] **Step 4:** `PYTEST device/ portal/ vlan/ contracts/` → verdi (aggiornare `test_archie_base_fields.py` alle nuove regole).
- [ ] **Step 5:** commit `feat(device): da Archie vendor obbligatorio, dove si trova modificabile, campi del Portal intoccabili`.

### Task 3: Contratti e device seguiti

**Files:**
- Modify: `backend/contracts/api.py` (campo `devices` / `validate`)
- Test: `backend/contracts/tests/test_api.py`

- [ ] **Step 1: test che falliscono:**
  - `test_contract_rejects_new_unfollowed_device` → device del cliente con `vendor=""`: POST contratto con quel device → 400, `devices` = «Dispositivi non seguiti in Archie: [id].»
  - `test_contract_filter_by_device` → `GET /api/contracts/?device=<id>` restituisce solo i contratti che coprono quel device.
  - `test_contract_keeps_device_that_lost_vendor` → contratto con device seguito; poi `vendor=""`; PATCH del contratto con `devices` invariati e `title` nuovo → 200; il dettaglio contiene ancora il device in `devices_detail`.
- [ ] **Step 2:** `PYTEST contracts/tests/test_api.py` → falliscono.
- [ ] **Step 3:** in `ContractSerializer.validate`: i device aggiunti (non già collegati all'istanza) devono avere `vendor in vendor_list()`; in `ContractFilter` nuovo `device = filters.NumberFilter(field_name="devices")`.
- [ ] **Step 4:** `PYTEST contracts/` → verdi (i device dei test esistenti dei contratti ricevono un vendor in elenco).
- [ ] **Step 5:** commit `feat(contracts): solo device seguiti nei nuovi collegamenti`.

### Task 4: Admin Django dei device

**Files:**
- Modify: `backend/device/admin.py`
- Create: `backend/device/templates/admin/device/set_vendor.html`
- Test: `backend/device/tests/test_device_admin.py` (nuovo)

**Interfaces:**
- Produces: `DeviceAdmin` con `list_editable=("vendor",)`, form con `vendor` a scelta (voci di `vendor_list()`, «—» vuoto, valore attuale se fuori elenco); `list_filter` con `VendorFilter` («Senza vendor», «Fuori elenco», una voce per vendor) + `customer`, `type`; azioni `set_vendor` (pagina intermedia) e `clear_vendor`; ogni cambio di vendor → `log_event(actor=request.user, action="update", instance=device, changes={"vendor": {"from": old, "to": new}}, request=request)`.

- [ ] **Step 1: test che falliscono** (client Django con superuser `force_login`):
  - `test_admin_changelist_filters` → `?vendor=__none__` mostra solo i senza vendor, `?vendor=__out__` solo quelli fuori elenco.
  - `test_admin_set_vendor_action_and_audit` → POST azione `set_vendor` su 2 device con `vendor="Philips"` → entrambi aggiornati, 2 `AuditEvent` con `changes["vendor"] == {"from": "", "to": "Philips"}`.
  - `test_admin_clear_vendor_action_and_audit` → `to == ""`.
  - `test_admin_list_editable_rejects_unknown_vendor` → POST del changelist con `vendor="Acme"` → non salvato.
- [ ] **Step 2:** `PYTEST device/tests/test_device_admin.py` → falliscono.
- [ ] **Step 3:** implementare come in **Produces** (Audit da `save_model` e dalle azioni; `list_display` con `vendor` dopo `customer`).
- [ ] **Step 4:** `PYTEST device/` → verdi.
- [ ] **Step 5:** commit `feat(device): vendor dall'admin Django con filtri, azioni e Audit`.

### Task 5: Modulo device nel frontend

**Files:**
- Modify: `frontend/src/features/devices/types.ts`, `devicePayload.ts`, `DeviceDialog.tsx`
- Test: `frontend/src/features/devices/devicePayload.test.ts`, `frontend/src/features/devices/DeviceDialog.test.tsx` (nuovo)

**Interfaces:**
- Produces: `DEVICE_BASE_FIELDS = ['site','type','status','manufacturer','model','serial_number','note','vendor','reparto','room','location']`; `DeviceListItem` + `vendor: string`, `reparto`, `room`; `DeviceDetail` + `note`, `location`, `inventario`, `ip`, `aetitle`, `vlan`, `wifi`, `rispacs`, `dose`, `manufacturer_logo_url`, `rispacs_links`; `DeviceBaseForm` con `vendor`, `reparto`, `room`, `location` e senza `inventario`.

- [ ] **Step 1: test che falliscono:** `devicePayload.test.ts` → payload con `vendor`, `reparto`, `room`, `location`, mai `inventario`/`ip`; `DeviceDialog.test.tsx` → il campo Vendor carica le voci da `/vendors/`; «Salva» senza vendor mostra «Scegli il vendor.» e non invia; con «Philips» il POST contiene `vendor: 'Philips'`.
- [ ] **Step 2:** `npx vitest run src/features/devices` → falliscono.
- [ ] **Step 3:** implementare; nel dialogo vendor obbligatorio (lista da `/vendors/`, più il valore attuale se fuori elenco), reparto/stanza/posizione come campi di testo.
- [ ] **Step 4:** test verdi; `npx tsc -b --force` pulito.
- [ ] **Step 5:** commit `feat(devices): vendor e posizione nel modulo del device`.

### Task 6: Pagina Device, finestra del device e sezione nel cliente

**Files:**
- Create: `frontend/src/pages/Devices.tsx`, `frontend/src/features/devices/DeviceDetailModal.tsx`, `frontend/src/features/devices/DeviceDetailModal.test.tsx`
- Modify: `frontend/src/App.tsx` (rotta `devices` con `RequirePerm perm="device.view_device"`), `frontend/src/layout/appNav.tsx` (voce «Device» in Anagrafiche dopo Monitor, icona `monitor` o la più adatta di `CampoIcon`; titolo `['/devices', 'Device']`), `frontend/src/utils/entityPaths.ts` (percorso del device se serve), `frontend/src/features/customers/CustomerDetailModal.tsx` (sezione Device sempre presente con `showDevices`, «Aggiungi device» con `canEditDevices`/add, righe che aprono la finestra del device)

**Interfaces:**
- Consumes: tipi e `DeviceDialog` (Task 5), API dei Task 1-2.
- Produces: `DeviceDetailModal` (props come gli altri `*DetailModal`: `detail`, `onClose`, `onSaved`, `canChange`, `canDelete`…); pagina `/devices?open=<id>`.

- [ ] **Step 1: test che falliscono** (`DeviceDetailModal.test.tsx`): sezioni «Identità», «Dove si trova», «Dal Portal», «Contratti»; in «Dal Portal» inventario, IP, AE title, VLAN/WiFi/RIS-PACS/DoseSR come testo con la nota «Si modificano dal Portal», nessun campo editabile lì neanche in «Modifica»; «Modifica» rende modificabili vendor, reparto, stanza, posizione e invia solo i campi cambiati; nessun testo WiFi segreto.
- [ ] **Step 2:** `npx vitest run src/features/devices` → falliscono.
- [ ] **Step 3:** finestra su `ui/campo/RecordModal` e `RecordParts` (modello: `InventoryDetailModal`), contratti da `/contracts/?device=<id>` (Task 3), solo con `contracts.view_contract`; pagina con `ServerDataGrid` (colonne Cliente, Sito, Tipo, Produttore, Modello, Seriale, Vendor, Stato, Reparto; filtri da intestazione cliente/vendor/tipo/stato; ricerca; «Nuovo device» con `device.add_device` che apre `DeviceDialog` con scelta del cliente); sezione del cliente come in **Files**.
- [ ] **Step 4:** in `frontend/`: `npx tsc -b --force`, `npm run build`, `npm run lint` (≤ 4 avvisi), `npx vitest run` tutti verdi; in `frontend-portal/`: `npx tsc -b --force`, `npm run lint` (≤ 7).
- [ ] **Step 5:** commit `feat(devices): pagina Device e finestra del device in Archie`.

### Task 7: Documenti, rilascio in dev

- [ ] **Step 1:** `CLAUDE.md` › «Device/VLAN exclusivity»: campi scrivibili da Archie (lista dei Global Constraints), regola vendor/visibilità, admin. `CHANGELOG.md` `[Unreleased]` `### Added`: pagina Device, vendor, regola, admin; **Dopo il deploy**: `migrate`; dall'admin Django assegnare il vendor ai device seguiti (prima nessun device è visibile in Archie); controllare che i gruppi dei tecnici abbiano `view/add/change_device`.
- [ ] **Step 2:** `generated.ts` rigenerato (schema da `spectacular` col working tree montato) + prettier.
- [ ] **Step 3:** stack dev `up -d --build backend cron text2sql-worker frontend frontend-portal`, `migrate` → `device.0011` applicata, `check` pulito; ricollegare `text2sql-worker` alla rete del prototipo; backend `PYTEST` completo verde.
- [ ] **Step 4:** commit `docs: device in Archie (fase 1)`.
