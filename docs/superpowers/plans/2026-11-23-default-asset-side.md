# Lato predefinito IT Asset / Device — piano di lavoro

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Site Repository e pagine Manutenzione si aprono sempre sul lato predefinito (IT Asset o Device) dell'utente, impostato per utente o per gruppo.

**Architecture:** `UserProfile.default_asset_side` e nuovo `GroupProfile.default_asset_side`; il server risolve il lato e lo manda in `/api/me/`; il frontend parte da `?lato=` o dal predefinito, senza più `localStorage`.

**Tech Stack:** Django 5 + DRF (pytest su SQLite in-memory), React 19 + TS + MUI v7, vitest.

**Spec:** `docs/superpowers/specs/2026-11-23-default-asset-side-design.md`

## Global Constraints

- Valori: utente `""` (Come il gruppo) / `inventory` / `device`; gruppo `""` (Nessuno) / `inventory` / `device`. Testi: «Lato predefinito», «Come il gruppo», «Nessuno», «IT Asset», «Device».
- Precedenza: utente > gruppi; gruppi concordi → quel lato; discordi o nessuno → `inventory`.
- `?lato=device|inventory` nell'indirizzo vince sul predefinito; il cambio con l'interruttore vale solo per la visita; nessun `localStorage` per il lato.
- Scrittura: solo con i permessi di oggi per gestire utenti e gruppi (`HasManageUsersPermission`).
- Test backend sul working tree: `docker compose -f docker-compose.yml -f docker-compose.dev.yml run --rm --no-deps -v ./backend:/app --entrypoint "" backend pytest <path> -q` (**`PYTEST`**).
- Commit su `develop` con la riga `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Utente in due gruppi, uno Device e uno senza impostazione → Device (i gruppi «Nessuno» non contano). Test in Task 1.
2. Utente senza profilo (`UserProfile` mancante) → `/api/me/` risponde con il lato dei gruppi, non errore. Test in Task 1.
3. Valore non ammesso (`"dev"`) in scrittura → 400. Test in Task 1.
4. Utente senza `device.view_device` con predefinito Device → resta su IT Asset, nessun errore. Test in Task 2.
5. Cambio lato nella pagina, poi uscita e rientro → si riparte dal predefinito. Test in Task 2.

---

### Task 1: Backend — campi, risoluzione, `/api/me/`, utenti e gruppi

**Files:**
- Modify: `backend/core/models.py` (`UserProfile`, nuovo `GroupProfile`), migrazione nuova di `core`
- Create: `backend/core/asset_side.py`
- Modify: `backend/core/me_api.py` (`_serialize`), `backend/core/admin_users_api.py` (`UserAdminProfileSerializer`, scrittura del profilo ~riga 391, `GroupAdminSerializer`, `GroupAdminWriteSerializer`, `GroupAdminCreateSerializer`, `GroupAdminViewSet.update/create`)
- Test: `backend/core/tests/test_default_asset_side.py`

**Interfaces:**
- Produces:
  - `ASSET_SIDES = ("inventory", "device")`; `UserProfile.default_asset_side = CharField(max_length=16, blank=True, default="")`; `GroupProfile(models.Model)`: `group = OneToOneField(auth.Group, CASCADE, related_name="profile")`, `default_asset_side` come sopra.
  - `resolve_default_asset_side(user) -> str` in `core/asset_side.py` (regole dei Global Constraints).
  - `/api/me/` → `default_asset_side: "inventory" | "device"`.
  - Utenti: `profile.default_asset_side` in lettura e scrittura. Gruppi: `default_asset_side` in lettura, scrittura (update) e creazione.

- [ ] **Step 1: Test che falliscono** (`make_archie_user`, gruppi con `GroupProfile`):
  - `test_user_setting_wins`: utente `device`, gruppo `inventory` → `"device"`.
  - `test_groups_agree`: utente `""`, gruppi `device` e `""` → `"device"`.
  - `test_groups_disagree_or_none`: gruppi `device` e `inventory` → `"inventory"`; nessun gruppo → `"inventory"`.
  - `test_me_reports_side`: `GET /api/me/` → `default_asset_side == "device"`; anche per un utente senza `UserProfile`.
  - `test_admin_write_user_and_group`: superuser fa PATCH `/api/admin-users/<id>/` con `{"profile": {"default_asset_side": "device"}}` → salvato; PATCH `/api/admin-groups/<id>/` con `{"default_asset_side": "device"}` → salvato e letto in GET; `"dev"` → 400 su entrambi.
- [ ] **Step 2:** `PYTEST core/tests/test_default_asset_side.py` → FAIL.
- [ ] **Step 3: Implementa** modello e migrazione (`makemigrations core`, poi `chown` del file come nella fase precedente), `resolve_default_asset_side`, i campi nelle API; nel gruppo `GroupProfile` si crea con `get_or_create` alla prima scrittura; la modifica entra nei `changed_fields` (Audit) come gli altri.
- [ ] **Step 4:** `PYTEST core` → PASS; `manage.py check` e `makemigrations --check --dry-run` puliti.
- [ ] **Step 5: Commit** `feat(core): lato predefinito IT Asset / Device per utente e gruppo`.

### Task 2: Frontend — le pagine partono dal predefinito

**Files:**
- Modify: `frontend/src/auth/AuthProvider.tsx` (tipo `me`: `default_asset_side?: 'inventory' | 'device'`), `frontend/src/features/maintenance/mtTarget.ts`, `frontend/src/features/maintenance/MtTargetSwitch.test.tsx`, `frontend/src/pages/SiteRepository.tsx` (righe ~61-95)
- Test: `MtTargetSwitch.test.tsx`

**Interfaces:**
- Produces: `useMtTarget(): [MtTarget, (t) => void, boolean]` invariata nella firma; parte da `?lato=` → `me.default_asset_side` → `'inventory'`; il setter cambia solo lo stato della pagina (e toglie `?lato=`). Il Site Repository usa la stessa regola (`'dev'` ↔ `device`, `'it'` ↔ `inventory`). `MT_TARGET_KEY` e `archie-siterepo-mode` eliminati.

- [ ] **Step 1: Test che falliscono** in `MtTargetSwitch.test.tsx` (mock di `useAuth` con `me.default_asset_side`):
  - parte da `device` col predefinito device; da `inventory` senza;
  - `?lato=inventory` vince su predefinito device;
  - dopo `set('inventory')` un nuovo render del hook riparte da `device` e `localStorage` resta vuoto;
  - senza `device.view_device` e predefinito device → `inventory`.
- [ ] **Step 2:** `npx vitest run src/features/maintenance` → FAIL.
- [ ] **Step 3: Implementa** in `mtTarget.ts` e `SiteRepository.tsx`; togli i test vecchi sulla memoria nel browser.
- [ ] **Step 4:** `tsc -b --force`, `npx vitest run` → PASS.
- [ ] **Step 5: Commit** `feat: Site Repository e Manutenzione si aprono sul lato predefinito`.

### Task 3: Frontend — campo nelle finestre Utente e Gruppo, chiusura

**Files:**
- Modify: `frontend/src/types/adminUsers.ts`, `frontend/src/features/users/UserDetailModal.tsx` (profilo: lettura, modifica, payload ~riga 164), `frontend/src/features/users/GroupDetailModal.tsx` (PATCH ~riga 85), i rispettivi `.test.tsx`, `CHANGELOG.md`

**Interfaces:**
- Consumes: campi API del Task 1.

- [ ] **Step 1: Test che falliscono**: nella finestra Utente in modifica, scegliere «Device» in «Lato predefinito» manda `profile.default_asset_side: 'device'`; in lettura mostra «Come il gruppo» per `""`. Nella finestra Gruppo, scegliere «Device» manda `default_asset_side: 'device'` nella PATCH; in lettura «Nessuno» per `""`.
- [ ] **Step 2:** `npx vitest run src/features/users` → FAIL.
- [ ] **Step 3: Implementa** il campo (select come «Area» nella finestra Utente; stesso stile nella finestra Gruppo).
- [ ] **Step 4: Catena di verifica**: backend `PYTEST` (tutto), `check`, `makemigrations --check`; `frontend/` `tsc -b --force`, `npm run build`, `npm run lint` (≤ 4 warning), `npx vitest run`; `frontend-portal/` `tsc -b --force` e `npm run build`.
- [ ] **Step 5:** voce `### Added` sotto `## [Unreleased]` in `CHANGELOG.md`; rebuild dello stack dev (`up -d --build backend cron frontend`) e `migrate`.
- [ ] **Step 6: Commit** `feat(users): lato predefinito nelle finestre Utente e Gruppo`.
