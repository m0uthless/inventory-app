# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project identity

**ARCHIE** (`inventory-app`) is an enterprise inventory/asset management platform built for **Biotron S.p.A.**, covering customers, sites, contacts, inventories (with metadata and encrypted credentials) and devices, plus Wiki, Maintenance, Issues, Area tasks, Drive, Contracts, Purchase Orders, Audit log, the PACS SQL generator and the other modules listed in `PRODUCT.md`.

- Backend: Django 5 + DRF + PostgreSQL + Redis. Frontend: React 19 + TypeScript (Vite) + MUI v7.
- Runtime: Docker Compose + Caddy (public reverse proxy, auto-TLS) + nginx (internal static/media serving).
- Repo: `m0uthless/inventory-app`. Dev machine: `poseidon`. Production: `archie` server, live at `archie.biotron.it` (main app) / `portal.biotron.it` (Portal), app deployed at `/opt/inventory-app`.
- **Sole developer / release manager:** Fede (Federico Mutuale). All work happens on the `develop` branch — **never commit directly to `main`**; releases go through the dedicated release toolchain (see below).

There are **two separate frontends** sharing the same backend: `frontend/` (main Archie app, internal staff) and `frontend-portal/` (customer-facing Portal, e.g. Biotron's AUSL BO tenant), plus a shared component library in `shared/src/`.

## Commands

Everything backend runs inside Docker; there's no local Python venv workflow described in the repo.

**Always use the dual-compose-file pattern for dev** — this is not optional, it's how the dev environment is defined:

```bash
cp .env.dev .env
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build
docker compose -f docker-compose.yml -f docker-compose.dev.yml exec backend python manage.py migrate
docker compose -f docker-compose.yml -f docker-compose.dev.yml exec backend python manage.py seed_defaults   # lookups + base groups/permissions
docker compose -f docker-compose.yml -f docker-compose.dev.yml exec backend python manage.py createsuperuser
```

One-off management commands (e.g. app-scoped migrations) use an empty entrypoint:
```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml run --entrypoint "" backend python manage.py migrate [app]
```

The container is always named **`backend`** — never `web`.

Common `make` targets (see `Makefile` for the full list): `make logs-backend`, `make shell` (Django shell), `make bash-backend`, `make migrate`, `make makemigrations-<app>`, `make smoke`. **The Makefile does NOT wrap the dual-file invocation** (`COMPOSE ?= docker compose`): targets that `exec` into an already-running stack work, but `make up` / `make rebuild` start the base file alone (no `env_file`, no Caddyfile) and `make health` still curls the old ports 6382/6383 — use the explicit dual-file commands for those (or `make COMPOSE="docker compose -f docker-compose.yml -f docker-compose.dev.yml" up`). In dev only Caddy is published: Archie on `http://localhost/`, Portal on `http://localhost:8081/`.

**Gotcha — the dev `backend` image bakes the code in (no bind mount):** `exec backend …` runs the code of the last build, so new/changed files are invisible to it. For tests/checks on the working tree mount it explicitly, and rebuild the stack (`up -d --build backend cron frontend`) to publish changes in dev:
```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml run --rm --no-deps -v ./backend:/app --entrypoint "" backend pytest -q
```

Backend tests (against the built image):
```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml exec backend pytest -q
docker compose -f docker-compose.yml -f docker-compose.dev.yml exec backend pytest path/to/test_x.py -q -k some_test
docker compose -f docker-compose.yml -f docker-compose.dev.yml exec backend python manage.py test
docker compose -f docker-compose.yml -f docker-compose.dev.yml exec backend python -m mypy --config-file mypy.ini .
```

Frontend (`frontend/` or `frontend-portal/`): standard npm scripts in each `package.json`.

Regenerate the typed API client from the live OpenAPI schema (`frontend/` only):
```bash
npm run gen:api          # writes src/api/generated.ts
```
The dev backend exposes no host port, so the default schema URL is unreachable: dump it with `exec backend python manage.py spectacular --file /tmp/schema.yml`, `docker compose cp` it out, and run `OPENAPI_URL=<file> npm run gen:api` + prettier.

Full local quality gate (mirrors CI):
```bash
./scripts/check.sh
SKIP_AUDIT=1 ./scripts/check.sh
```
**Known issue:** `scripts/check-frontend.sh` references a `frontend-auslbo` directory that doesn't exist in this checkout (the real directory is `frontend-portal`) — that half of the script fails as-is. Check `frontend/` and `frontend-portal/` manually until the script is fixed.

Smoke tests: `make smoke` (`./scripts/smoke.sh full`) / `make smoke-quick`.

### Mandatory pre-delivery verification chain

Before considering any change complete, run the full chain and compare against baseline — **any new problem beyond baseline is a blocker**:

- Frontend: `tsc -b --force` → `npm run build` → `npm run lint` (baseline: `frontend/` 4 warnings, `frontend-portal/` 7 warnings, 0 errors) → `npx vitest run` (baseline: `frontend/` 438/438 in 90 files, as of v1.2.0, 2026-11-21)
- Backend: `python manage.py check` → `makemigrations --check --dry-run`
- Any new migration: apply and verify it before considering the change done.

## Architecture

### Backend: app-per-domain Django project

`backend/config/` is the Django project; each business domain is its own app at `backend/<app>/`. `core/` holds cross-cutting infrastructure, not a domain of its own.

All API routes are registered in `backend/config/urls.py` via a single DRF `DefaultRouter`.

### `core/` — shared infrastructure, read before touching cross-cutting behavior

- `core/soft_delete.py` — `?include_deleted=1` / `?only_deleted=1` query params, centralized soft-delete convention.
- `core/mixins.py` — `SoftDeleteAuditMixin`, `RestoreActionMixin`, `PurgeActionMixin`, `CustomFieldsValidationMixin`. Most viewsets compose these instead of reimplementing delete/restore/purge.
- `core/permissions.py` — shared DRF permission classes (`CanRestoreModelPermission`, `IsStaffOrAdminGroup`, `HasManageUsersPermission`, etc.).
- `core/crypto.py` — Fernet at-rest encryption for sensitive fields (inventory/VPN/WiFi credentials); requires `FIELD_ENCRYPTION_KEY` in production. Decrypted-secret read access is additionally gated by dedicated permissions (`inventory.view_secrets`, `crm.view_vpn_secrets`, `device.view_wifi_secrets`).
- `core/restore_policy.py` / `core/restore_actions.py` / `core/purge_policy.py` — parent/child restore blocking (`409` with `{detail, blocked_by}`) and purge eligibility.
- `core/middleware.py` — `SessionIdleTimeoutMiddleware`, `CsrfAllowAllOriginsMiddleware` (dev/LAN-only escape hatch).

### Security barrier: Portal / Archie access separation — READ BEFORE ADDING ANY VIEWSET

`IsInternalOrPortalDedicatedApp` in `DEFAULT_PERMISSION_CLASSES` is the core gate separating internal-staff access (Archie) from customer access (Portal) — this closed audit finding WP-03. It lives in `portal/permissions.py` and applies only while a view keeps the default: **any ViewSet, `@action` or APIView that sets its own `permission_classes` must include it explicitly**, or it silently bypasses the Portal/Archie boundary. Check this proactively whenever adding an endpoint — it was caught for `NotificationViewSet` (0.9.x) and again in 1.2.0 for Wiki, Drive, PO, Dashboard and «Novità» actions.

Since the 2026-11-15 QA fix (H-01) a non-Portal session passes the barrier **only with `core.access_archie`** (or superuser), and login refuses users with neither Archie access nor a Portal profile even when no `ambito` is sent. Test users hitting barrier-protected endpoints must have `access_archie`: use `core.testing.make_archie_user()`.

### Module switches (pagina «Moduli»)

A superuser can switch whole modules off for everyone else (`core/modules.py` registry, `core.ModuleSwitch`, cached). `core.middleware.ModuleSwitchMiddleware` answers 404 to `/api/<segment>/` of a disabled module for non-superusers, so it also covers actions with their own `permission_classes` and hand-written APIViews. **When adding an endpoint, route or cron job for a switchable module, register it**: API segments in `core/modules.py`, routes/widgets/permissions in `frontend/src/modules/moduleRegistry.ts` (keys must match), and guard cron jobs with `is_module_enabled()`. In the frontend `hasPerm()` returns false for permissions of a disabled module (non-superusers), and `ModuleGate` shows the 404 on its pages.

### Auth & CSRF

Session-based (cookie) auth, not tokens. Frontend uses axios `withCredentials` + XSRF defaults (`X-CSRFToken` header from cookie). Key endpoints: `POST /api/auth/login/`, `POST /api/auth/logout/`, `GET /api/auth/csrf/`, `GET /api/me/`, `POST /api/me/change-password/`.

**`SESSION_COOKIE_DOMAIN` must remain unset in production.** This is documented as must-not-set in both `settings.py` and `.env.example`. Setting it would share the session cookie across `archie.biotron.it` / `portal.biotron.it`, which breaks the server-side `ambito` session mechanism for users with dual profiles (internal + portal access).

`CSRF_ALLOW_ALL_ORIGINS=1` (env var) swaps in `core.middleware.CsrfAllowAllOriginsMiddleware`. Settings.py enforces this can only be enabled when `DEBUG=1` — dev/LAN-only, never a pattern to extend into prod.

### Soft delete / restore / purge convention

`deleted_at` field, `?include_deleted=1` / `?only_deleted=1` list filters, `POST /api/<resource>/<id>/restore/`, bulk `POST /api/<resource>/bulk_restore/` with `{"ids":[...]}`. Restore blocked with `409` and `{"detail": "<reason>"}` if a required parent is still trashed (`core/restore_policy.py`); bulk restore restores the rest and answers `{restored, count, blocked: [{id, reason}], blocked_count}`. Legacy alias paths (`/api/inventory/...`, `/api/custom-fields/...`) exist purely for backward compatibility — canonical routes are the router-registered plural ones (`/api/inventories/...`, `/api/custom-field-definitions/...`).

### Migration discipline

**Never edit an already-applied migration.** Always create a new `AlterField`/`AddField` migration instead. Use `migrate --fake` only for the schema-already-exists edge case.

### Drive module

File/folder storage with API-side ACLs (`backend/drive/`). Nginx (`nginx/backend.conf`) deliberately answers 404 on `/api/media/drive/` and on every other private media prefix (Wiki and issue attachments, contracts, purchase orders, expense receipts, device WiFi, ServiceNow cases, maintenance events, report screenshots) — files must be served through the API so ACL checks aren't bypassable. A new FileField with private content needs its own `location ^~ … { return 404; }` pair; never add a static/nginx passthrough.

### Portal (multi-tenant scoping)

`backend/portal/` + `frontend-portal/` implement the customer-facing portal. Tenant scoping is enforced entirely server-side from `request.user` — never trust a client-supplied header/param as a tenant boundary in portal code.

**Device/VLAN exclusivity (since 2026-11-21, «Device in Archie»):** a `Device` exists in Archie **only if its `vendor` is one of the current entries of the «Vendor» list** (`general.vendors`, `core.app_settings.vendor_list()`); empty or unlisted vendor → invisible to Archie (404), also on `/api/device-wifi/` and `/api/device-rispacs/`. «Archie context» = `portal.permissions.is_archie_context(request)` (Archie access and session `ambito != "portal"`; a superuser working from the Portal is Portal context). From Archie the writable fields are `customer` (create only), `site`, `type`, `status`, `manufacturer`, `model`, `serial_number`, `note`, `vendor` (required, from the list), `reparto`, `room`, `location`; the server silently drops the Portal-only ones (`inventario`, `ip`, `aetitle`, `vlan`, `wifi`, `rispacs`, `dose`). The Portal never sees nor writes `vendor`. Following an existing Portal device = assigning its vendor from the Django admin (`DeviceAdmin`: editable Vendor column, filters, «Imposta vendor…» / «Togli il vendor», every change logged to Archie's Audit). New contract links accept only followed devices; already linked ones stay. `VLAN`, `DeviceWifi` (Fernet-encrypted password, `.p12` upload), `Rispacs` M2M, `DeviceType` (with `dose_sr`) and `DeviceManufacturer` (logo) editing remain **exclusive to `frontend-portal`**. Maintenance plans on devices: phase 2, not built yet.

### Impostazioni di Archie (app settings)

Application-level settings live in `core.AppSetting` (key/value) behind the typed registry `core/app_settings.py` (`get_setting`, `set_settings`, `office_emails`); API `GET/PATCH /api/app-settings/`, page `/impostazioni`. Access: superuser or `core.manage_app_settings`. Add new settings to the registry (key, section, kind, default, bounds), never read `AppSetting` rows directly.

### Custom fields

`backend/custom_fields/` provides a generic, admin-configurable custom-fields system; `core.mixins.CustomFieldsValidationMixin` is how app serializers validate/normalize the `custom_fields` payload.

### Frontend structure

**Known bug pattern — static theme import:** `import { theme } from '../theme'` at module level always resolves to the default light theme (`createArchieTheme('default', 'light')`) regardless of the user's palette (`default`/`blu`/`indaco` in `theme/themeRegistry.ts`) and light/dark mode. Always use the `useTheme()` hook inside components instead.

**Explicit exception:** hardcoded hex color values in `pianoFerieShared.ts` are intentional and must **not** be changed as part of any color/theme refactor.

### Runtime topology (docker-compose.yml)

`caddy` (edge proxy, ports 80/443/8081) → `frontend` / `frontend-portal` (static builds, internal 8080) and `backend_nginx` (static/media + proxy to `backend`). `backend` is Django/Gunicorn behind nginx, healthcheck on `/api/health/`. `db` is Postgres 16, `redis` is cache/broker. `text2sql-worker` (same image, `manage.py text2sql_worker`) processes the PACS SQL generator queue against an external Ollama (`OLLAMA_URL`). `cron` runs the same backend image with an empty entrypoint, looping management commands directly in shell (`refresh_notifications` every 15 min, `send_deadline_digest` (in-app maintenance digest + office maintenance email) and `send_contract_reminders` checked every 15 min but acting only at 8:00 local, `close_resolved_issues` every hour) — there is no Celery beat or real scheduler. Migrations never run at container start (`RUN_MIGRATIONS=0` on every service in the base compose file): `migrate` is always an explicit step, in dev too. `RUN_COLLECTSTATIC` defaults to `1` for `backend` (0 for `cron`/`text2sql-worker`). The prod override adds `FAIL_ON_PENDING_MIGRATIONS=1` (backend and cron refuse to start with pending migrations) and `DJANGO_RUN_DEPLOY_CHECK=1`.

Dev override: `docker-compose.dev.yml` (only `env_file: .env.dev`, `deploy/Caddyfile.dev` and the dev build args — no host ports besides Caddy's). Production override: `docker-compose.prod.yml` + `.env.prod`.

**Known Caddy/Docker issue (prod):** when git replaces the Caddyfile (new inode), a running Caddy container's bind mount can retain the old inode, and `caddy reload` reports "config is unchanged" even though the file changed. Fix: `docker compose $COMPOSE_FILES up -d --force-recreate caddy`. Treat `force-recreate caddy` as the standard post-deploy step whenever the Caddyfile changes, not just a fallback when reload fails.

## Release & versioning workflow

For releases, changelog edits or packaging use the `archie-release` skill. Always-on rules: never commit to `main`; changelog entries go under `## [Unreleased]` with English section headers only (`Added`/`Changed`/`Fixed`/`Security`), never a version header. Fede does not want delivery zips: publish changes to the dev stack instead.

## Roadmap guardrails

- The PACS text-to-SQL generator (formerly `pacs_sql`, on hold) was **unblocked by Fede on 2026-11-20** and shipped in v1.1.0 as the `text2sql` app under Conoscenza (module switched off in prod until an Ollama host with `qwen2.5-coder:7b` exists) — see `docs/superpowers/specs/2026-11-20-text2sql-design.md`. It only generates queries; Archie never connects to or executes anything on the PACS.
- `pacs_log_report.py` (if encountered) is a standalone local tool and will **not** be integrated into Archie — it belongs to a separate future project.

## Security notes worth carrying into any change

- Never remove/weaken the `FIELD_ENCRYPTION_KEY` requirement or the secrets-permission gates in `core/permissions.py` without deliberate discussion.
- Never treat a client-supplied value as a tenant/permission boundary in `portal/` — scoping must be re-derived server-side from `request.user`.
- Any new ViewSet must extend `IsInternalOrPortalDedicatedApp` (or an equivalent explicit check) — don't let a new endpoint silently bypass the Portal/Archie barrier.
- `SESSION_COOKIE_DOMAIN` must stay unset in production — flag it if you ever see it set.
- No compose file publishes Postgres (`5432`) any more, and `CSRF_ALLOW_ALL_ORIGINS=1` is a dev/LAN convenience only — flag either if seen enabled outside `.env.dev`.
