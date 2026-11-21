# Via il vendor dal cliente — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** togliere del tutto il vendor (`Customer.status` / `core.CustomerStatus`) dal cliente e dare alla Società dei contratti un elenco «Vendor» modificabile nelle Impostazioni di Archie.

**Architecture:** nuovo tipo di impostazione `lines` e chiave `general.vendors` nel registro `core/app_settings.py`, letto da tutti gli utenti Archie con `GET /api/vendors/`. `Contract.company` passa da FK a testo con migrazione dati. Poi `Customer.status` e il modello `CustomerStatus` spariscono (migrazioni `RemoveField` + `DeleteModel`) con tutto il codice e l'interfaccia che li usano.

**Tech Stack:** Django 5 + DRF, pytest; React 19 + TS + MUI v7, vitest.

**Spec:** `docs/superpowers/specs/2026-11-21-remove-customer-vendor-design.md`

## Global Constraints

- Lavoro sul ramo `develop`; mai commit su `main`.
- Test backend sul working tree: `docker compose -f docker-compose.yml -f docker-compose.dev.yml run --rm --no-deps -v ./backend:/app --entrypoint "" backend pytest -q <path>` (abbreviato sotto come `PYTEST <path>`).
- Elenco predefinito: `Biotron`, `Philips`, `Medical Imaging` (corretto il refuso «Medial Imaging»).
- Impostazione: chiave `general.vendors`, sezione `general` con etichetta «Anagrafiche», etichetta «Vendor», tipo `lines`; al massimo 50 voci da 64 caratteri; almeno una voce.
- Società del contratto: `CharField(max_length=64, blank=True, default="")`, obbligatoria in creazione, nessun valore proposto.
- Testi dell'interfaccia solo in italiano. Colori solo da `useTheme()`/token.
- Ogni nuovo endpoint include `IsInternalOrPortalDedicatedApp` nei `permission_classes`.
- Non toccare `SiteStatus` né lo `status` di siti, inventari, issue, device: solo lo status del **cliente**.
- CHANGELOG: sotto `## [Unreleased]`, intestazioni inglesi.

## Review Focus

1. Contratto con una Società poi tolta dall'elenco: modificare altri campi (titolo, note) deve riuscire e conservare la Società → test in Task 2.
2. Elenco «Vendor» con spazi, righe vuote, doppioni con maiuscole diverse → normalizzato, primo vince; elenco vuoto → errore «Serve almeno una voce.» → test in Task 1.
3. Vecchi link e viste salvate con `?company=3` (id numerico) sui Contratti, o `?status=2` sui Clienti: nessun 500, filtro senza risultati / ignorato → test in Task 2 e Task 3.
4. Sessione Portal su `GET /api/vendors/` → 403 → test in Task 1.
5. Email del promemoria di un contratto senza Società (valore vuoto ereditato) → nessun « · » orfano → test in Task 2.

---

### Task 1: Elenco «Vendor» nelle Impostazioni e `GET /api/vendors/`

**Files:**
- Modify: `backend/core/app_settings.py`
- Modify: `backend/core/app_settings_api.py`
- Modify: `backend/config/urls.py`
- Test: `backend/core/tests/test_app_settings.py`

**Interfaces:**
- Produces: `parse_lines(raw: str) -> list[str]` (normalizza: strip, scarta vuote, doppioni case-insensitive, primo vince); `vendor_list() -> list[str]`; `SettingDef("general.vendors", "general", "Vendor", "lines", "Biotron\nPhilips\nMedical Imaging", None, 50)`; `SECTIONS` con `"general": "Anagrafiche"` **prima** di contracts; valore tipizzato di un `lines` = `list[str]`, testo salvato = voci unite da `"\n"`. `GET /api/vendors/` → `["Biotron", "Philips", "Medical Imaging"]` (lista JSON semplice).

- [ ] **Step 1: test che falliscono** in `test_app_settings.py`:
  - `test_vendors_default` → `get_setting("general.vendors") == ["Biotron", "Philips", "Medical Imaging"]`.
  - `test_patch_vendors_normalizes` → PATCH `{"general.vendors": "  Philips\n\nphilips\nBiotron \n"}` dal manager → 200 e `vendor_list() == ["Philips", "Biotron"]`.
  - `test_patch_vendors_rejects_empty` → PATCH `{"general.vendors": " \n "}` → 400, errore per chiave `"general.vendors"` == `"Serve almeno una voce."`.
  - `test_patch_vendors_rejects_long_item` → voce di 65 caratteri → 400 con `"Ogni voce al massimo 64 caratteri."`; 51 voci → 400 con `"Al massimo 50 voci."`.
  - `test_vendors_endpoint_any_archie_user` → `make_archie_user()` senza permessi: `GET /api/vendors/` → 200, lista predefinita.
  - `test_vendors_endpoint_refuses_portal` → utente con solo profilo Portal (usare l'helper già usato dai test della barriera, es. in `config/tests/test_archie_access_gate.py`) → 403; anonimo → 403/401.
  - `test_get_sections_order` → la GET di `/api/app-settings/` ha le sezioni `["general", "contracts", "maintenance"]` e `general.vendors` con `kind == "lines"`.
- [ ] **Step 2:** `PYTEST core/tests/test_app_settings.py` → i nuovi falliscono.
- [ ] **Step 3: implementa** in `app_settings.py`: `parse_lines`, ramo `kind == "lines"` in `_coerce` (messaggi esatti sopra; `d.max` = numero massimo di voci), `vendor_list()`, nuova voce in `SETTINGS` e `SECTIONS`; in `all_settings` il `default` di un `lines` va restituito come lista (`parse_lines(d.default)`). In `app_settings_api.py` `VendorsView(APIView)` con `permission_classes = [IsAuthenticated, IsInternalOrPortalDedicatedApp]`, `get` → `Response(vendor_list())`; rotta `path("api/vendors/", VendorsView.as_view())` in `urls.py`. Le modifiche vanno già nell'Audit tramite `set_settings`.
- [ ] **Step 4:** `PYTEST core/tests/test_app_settings.py` → tutti verdi.
- [ ] **Step 5:** commit `feat(settings): elenco «Vendor» nelle Impostazioni di Archie e GET /api/vendors/`.

### Task 2: Società del contratto come testo dall'elenco «Vendor»

**Files:**
- Create: `backend/contracts/migrations/0005_company_text.py`
- Modify: `backend/contracts/models.py:104-110`, `backend/contracts/api.py` (serializer ~135/157 e `validate` ~265, `ContractFilter` ~290, `ordering_fields` ~345, `get_queryset` ~353, `stats` ~376), `backend/contracts/reminders.py:81,107`
- Test: `backend/contracts/tests/test_api.py`, `backend/contracts/tests/test_reminders.py`, `backend/contracts/tests/test_migration_company_text.py` (nuovo)

**Interfaces:**
- Consumes: `vendor_list()` (Task 1).
- Produces: `Contract.company: str` (`""` = nessuna). API: `company` stringa in lettura e scrittura; **`company_label` rimosso**; filtro `?company=<nome>` esatto; ordinamento `company`.

- [ ] **Step 1: test che falliscono:**
  - `test_create_requires_company` → POST senza `company` → 400, `errors["company"] == ["Scegli la società."]`.
  - `test_create_rejects_company_not_in_list` → `company="Acme"` → 400, `["Scegli una società dall'elenco Vendor."]`.
  - `test_create_with_listed_company` → `company="Philips"` → 201, risposta `company == "Philips"`, nessuna chiave `company_label`.
  - `test_update_keeps_removed_company` → contratto con `company="Medical Imaging"`, poi `set_settings({"general.vendors": "Biotron\nPhilips"})`, PATCH `{"title": "Nuovo"}` → 200, `company` invariato; PATCH `{"company": "Medical Imaging"}` → 200; PATCH `{"company": "Acme"}` → 400.
  - `test_filter_by_company_name` → `?company=Philips` restituisce solo quelli Philips; `?company=3` → 200 e lista vuota.
  - `test_stats_filter_by_company_name` → `/api/contracts/stats/?company=Philips` conta solo quelli.
  - `test_ordering_by_company` → `?ordering=company` ordina alfabeticamente.
  - In `test_reminders.py`: `test_reminder_email_without_company` → contratto con `company=""` → corpo HTML senza `" · </span>"` finale; con `company="Philips"` contiene `"· Philips"`.
  - `test_migration_company_text.py`: il repo non ha test di migrazione né `django_test_migrations`; usare `django.db.migrations.executor.MigrationExecutor` (`migrate` a `contracts.0004` + `crm`/`core` correnti, creare con `apps.get_model` un `CustomerStatus` «Philips » e due contratti, uno con company e uno senza, `migrate` a `contracts.0005_company_text`, poi rimigrare all'ultima): label copiata senza spazi (`"Philips"`), FK nulla → `""`. Marcare `@pytest.mark.django_db(transaction=True)`.
- [ ] **Step 2:** `PYTEST contracts/` → i nuovi falliscono.
- [ ] **Step 3: migrazione `0005_company_text`:** `AddField company_name CharField(64, blank=True, default="")` → `RunPython(forwards, noop)` che copia `company.label.strip()[:64]` → `RemoveField company` → `RenameField company_name → company`. Dipendenze: `("contracts", "0004_contractreminder")`.
- [ ] **Step 4: codice:** modello `company = models.CharField("Società", max_length=64, blank=True, default="")`, via l'import di `CustomerStatus`. Serializer: `company = serializers.CharField(max_length=64, required=False, allow_blank=True)`, via `company_label` dai campi; in `validate`: in creazione vuota → `"Scegli la società."`; valore non in `vendor_list()` e (creazione o diverso da `inst.company`) → `"Scegli una società dall'elenco Vendor."`; via la proposta dal cliente. `ContractFilter.company = filters.CharFilter(field_name="company")`. `ordering_fields`: `company__label` → `company`. `select_related` senza `"company"`. `stats`: `company` filtrato come stringa (`base.filter(company=v)`), `customer`/`seller` restano numerici. `reminders.py`: `"company_label": contract.company`, via `"company"` da `select_related`.
- [ ] **Step 5:** `PYTEST contracts/` → verdi (aggiornare i test esistenti che passano `company=<CustomerStatus>` usando i nomi).
- [ ] **Step 6:** commit `feat(contracts): società come testo dall'elenco Vendor`.

### Task 3: Via il vendor dal cliente e il modello `CustomerStatus`

**Files:**
- Create: `backend/crm/migrations/0012_remove_customer_status.py`, `backend/core/migrations/0053_delete_customerstatus.py`
- Modify: `backend/crm/models.py:6,22`; `backend/crm/api.py` solo righe del **Customer** (`fields` filtro ~77, `status_key`/`status_label` ~155-156, campi ~232-234, ordering ~295-296, `get_queryset` ~363-367, `by_vendor` ~497/535, export ~559/602 — **non** le righe del Site da ~650 in poi né `site.status` nell'export); `backend/config/search_api.py:112`; `backend/crm/management/commands/import_customers.py`; `backend/issues/models.py:4,29`; `backend/core/models.py:41-…`; `backend/core/admin.py:5,68-72`; `backend/core/api.py:32,102-151`; `backend/config/urls.py:27,171`; `backend/core/management/commands/seed_defaults.py:13-22`; `backend/conftest.py:60-…`; tutti i test che creano `CustomerStatus` (~89 file: `grep -rln "CustomerStatus\|customer_status" backend --include=*.py`)
- Test: `backend/crm/tests/test_customer_list_filters.py`, `backend/crm/tests/test_export_site_repository.py`, `backend/crm/tests/test_customer_restyle.py`

**Interfaces:**
- Consumes: Task 2 (la FK di `Contract` verso `CustomerStatus` non esiste più).
- Produces: API clienti senza `status`, `status_key`, `status_label`; riepilogo clienti senza `by_vendor`; export Excel del Site Repository senza la colonna del vendor del cliente; `/api/customer-statuses/` → 404.

- [ ] **Step 1: test che falliscono:**
  - `test_customer_payload_has_no_vendor` → GET lista e dettaglio cliente: nessuna chiave `status`, `status_key`, `status_label`.
  - `test_create_customer_without_vendor` → POST con solo `name` (e i campi obbligatori rimasti) → 201.
  - `test_customer_list_ignores_old_status_param` → `?status=2` → 200 con tutti i clienti.
  - `test_summary_has_no_by_vendor` → riepilogo senza `by_vendor`.
  - `test_export_has_no_vendor_column` → intestazioni dell'export Excel senza la colonna del vendor del cliente (aggiornare il test esistente con le intestazioni attese).
  - `test_customer_statuses_route_gone` → `GET /api/customer-statuses/` → 404.
- [ ] **Step 2:** `PYTEST crm/` → i nuovi falliscono.
- [ ] **Step 3: migrazioni:** `crm.0012`: `RemoveField("customer", "status")`, dipende da `crm.0011` e `contracts.0005_company_text`. `core.0053`: `DeleteModel("CustomerStatus")`, dipende da `core.0052` e `crm.0012`. Nessun dato da copiare.
- [ ] **Step 4: codice:** togliere tutti gli usi elencati in **Files**. `import_customers`: colonne `status*` ignorate, help aggiornato. Cliente segnaposto delle issue: crearlo senza status. `seed_defaults`: via il blocco `customer_statuses`. Nell'export togliere anche l'intestazione corrispondente.
- [ ] **Step 5: sweep dei test:** in ogni file trovato dal grep togliere la creazione di `CustomerStatus` e l'argomento `status=…` **solo** dalle chiamate `Customer.objects.create`/`Customer(...)`; togliere la fixture `customer_status` da `conftest.py` e dai parametri dei test che la chiedono. Non toccare `status=` di Site, Inventory, Issue, Device, Contract.
- [ ] **Step 6:** `python manage.py makemigrations --check --dry-run` (con il mount del working tree) → «No changes detected»; `PYTEST` intero → verde; `python -m mypy --config-file mypy.ini .` → nessun errore nuovo.
- [ ] **Step 7:** commit `refactor(crm): via il vendor dal cliente e il lookup CustomerStatus`.

### Task 4: Impostazioni nell'interfaccia — campo «Vendor»

**Files:**
- Modify: `frontend/src/features/settings/appSettingsApi.ts`, `frontend/src/pages/AppSettings.tsx`
- Test: `frontend/src/pages/AppSettings.test.tsx`

**Interfaces:**
- Consumes: GET/PATCH `/api/app-settings/` (Task 1): `kind: 'lines'`, `value: string[]`.
- Produces: `AppSettingRow.kind: 'emails' | 'int' | 'lines'`, `SettingValue = string | number | string[]`.

- [ ] **Step 1: test che falliscono** in `AppSettings.test.tsx`: la sezione «Anagrafiche» compare per prima con un'area di testo «Vendor» che mostra una voce per riga; scrivendo `"Biotron\nPhilips\n"` e «Salva» la PATCH riceve `{"general.vendors": "Biotron\nPhilips\n"}` (testo; normalizza il server); con l'area vuota «Salva» è disabilitato e compare «Serve almeno una voce.»; sotto l'area le voci come chip (come per le email).
- [ ] **Step 2:** `npx vitest run src/pages/AppSettings.test.tsx` → fallisce.
- [ ] **Step 3:** sezione «Anagrafiche» resa come le altre; campo `lines` = `TextField multiline minRows={3}` con il valore iniziale `value.join('\n')`, chip delle voci normalizzate lato client (strip, vuote e doppioni case-insensitive tolti).
- [ ] **Step 4:** test verdi.
- [ ] **Step 5:** commit `feat(settings): sezione Anagrafiche con l'elenco Vendor`.

### Task 5: Contratti nell'interfaccia — Società dall'elenco

**Files:**
- Modify: `frontend/src/features/contracts/types.ts:65-66,111-…`, `contractForm.ts:14,74,83,112`, `ContractFormParts.tsx:85,143-166`, `ContractDialog.tsx:31,41`, `ContractDetailCard.tsx:32,60,69-73,103,141,260-265`, `frontend/src/pages/Contracts.tsx:52,69,119,130-161,193,404-437`
- Test: `frontend/src/features/contracts/ContractDialog.test.tsx`, `contractForm.test.ts`

**Interfaces:**
- Consumes: `GET /api/vendors/` → `string[]`; `Contract.company: string` (Task 2).
- Produces: `CompanyOption` eliminato; prop `companies: string[]` dove prima c'era `CompanyOption[]`; `ContractForm.company: string` (`''` = non scelta).

- [ ] **Step 1: test che falliscono:**
  - `ContractDialog.test.tsx`: la Società parte vuota con il segnaposto «Scegli…» (niente più «Dal cliente»/«Proposta dal cliente»); senza Società «Salva» mostra l'errore «Scegli la società.» e non invia; scegliendo «Philips» il payload ha `company: "Philips"`; cambiando cliente la Società scelta **resta**.
  - In modifica di un contratto con `company: "Medical Imaging"` non più in elenco, l'opzione compare comunque (marcata «(non più nell'elenco)») ed è selezionata.
  - `contractForm.test.ts`: `toPayload` passa `company` come stringa.
- [ ] **Step 2:** `npx vitest run src/features/contracts` → falliscono.
- [ ] **Step 3:** leggere l'elenco una volta da `/vendors/` in `Contracts.tsx` (al posto di `/customer-statuses/`); colonna e ordinamento su `company` (orderingMap `company: 'company'`), filtro da intestazione con le voci dell'elenco più i valori presenti, parametro URL `company` come stringa (`useUrlStringParam`); band e finestra mostrano `d.company`; validazione client «Scegli la società.» in creazione.
- [ ] **Step 4:** test verdi.
- [ ] **Step 5:** commit `feat(contracts): società scelta dall'elenco Vendor nell'interfaccia`.

### Task 6: Clienti e Site Repository senza vendor nell'interfaccia

**Files:**
- Modify: `frontend/src/pages/Customers.tsx` (colonna ~147-150, card mobile ~217, colQ/filtri ~233-328, form ~359, lettura ~393), `frontend/src/features/customers/CustomerKpis.tsx` (tessera «Per vendor», `by_vendor`, `onVendor`, `vendorColor`), `CustomerDialog.tsx` (prop `statuses`, campo Vendor, `FIELD_LABEL.status`), `CustomerDetailModal.tsx` (tipi, `Draft.status`, chip ~206, campo ~305-307, etichetta errori ~378, prop `statuses`/`vendorColor`), `customerUi.tsx` (via `VendorMark`, `vendorColorOf`, `VENDOR_SLOTS` se non più usati), `features/records/PushedRecord.tsx:12,61-78`, `pages/SiteRepository.tsx:25,93-103,389,491`, `features/siterepo/RepoTree.tsx:108-133` (prop `vendorColor` e pallino), `shared/src/crm/crmTypes.ts` (campi status del **cliente**), `frontend/src/api/generated.ts` (rigenerato)
- Test: `frontend/src/features/customers/CustomerDetailModal.test.tsx` e i test che passano `statuses`/`vendorColor`

**Interfaces:**
- Consumes: API clienti senza `status*` (Task 3).
- Produces: componenti cliente senza prop `statuses` né `vendorColor`; `CustomerBlock` senza `vendorColor`.

- [ ] **Step 1: test che falliscono:** `CustomerDetailModal.test.tsx` — nessun testo «Vendor» né in lettura né in «Modifica»; il PATCH non contiene `status`. Aggiornare i render esistenti togliendo `statuses` e `vendorColor`.
- [ ] **Step 2:** `npx vitest run src/features/customers` → falliscono.
- [ ] **Step 3:** togliere ogni uso elencato in **Files**; nessuna chiamata a `/customer-statuses/` rimasta (`grep -rn "customer-statuses" frontend/src shared/src frontend-portal/src` → vuoto, `generated.ts` escluso prima della rigenerazione). `clientChipPalette` resta (lo usano i PO). Rigenerare `generated.ts` come descritto in `CLAUDE.md` (dump con `spectacular` dal backend ricostruito) + prettier.
- [ ] **Step 4:** in `frontend/`: `npx tsc -b --force`, `npm run build`, `npm run lint` (≤ 4 avvisi), `npx vitest run` (tutti verdi); in `frontend-portal/`: `npx tsc -b --force`, `npm run lint` (≤ 7 avvisi).
- [ ] **Step 5:** commit `refactor(customers): via il vendor da clienti e Site Repository`.

### Task 7: Changelog, rilascio in dev e verifica

**Files:**
- Modify: `CHANGELOG.md` (`## [Unreleased]`)

- [ ] **Step 1:** CHANGELOG sotto `[Unreleased]`, `### Changed`: il vendor non è più un dato del cliente (tolto da elenco, finestra, Site Repository, export, import; via `/api/customer-statuses/`); la Società dei contratti si sceglie dall'elenco «Vendor» in Impostazioni di Archie › Anagrafiche (`GET /api/vendors/`), obbligatoria, senza proposta dal cliente; `company` dell'API Contratti è il nome (via `company_label`, filtro `?company=<nome>`). Migrazioni `contracts.0005`, `crm.0012`, `core.0053`. **Dopo il deploy**: `migrate`; controllare l'elenco «Vendor» (parte con Biotron, Philips, Medical Imaging; i contratti conservano la loro Società anche se diversa). Il vendor andrà su inventari e device in un lavoro successivo.
- [ ] **Step 2:** stack dev: `docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build backend cron text2sql-worker frontend frontend-portal`, poi `exec backend python manage.py migrate` → applicate le tre migrazioni; `exec backend python manage.py check` → nessun problema; nel DB dev i 24 contratti hanno ancora la Società (Biotron 5, Philips 9, Medical Imaging 10).
- [ ] **Step 3:** verifica nel browser (Playwright, login se serve): Clienti senza colonna/filtro/tessera Vendor; finestra cliente senza Vendor; Site Repository senza pallino; Impostazioni › Anagrafiche modifica l'elenco; nuovo contratto con Società obbligatoria; contratto esistente mostra la Società.
- [ ] **Step 4:** commit `docs: changelog vendor tolto dal cliente`.
