# ARCHIE (`inventory-app`)

Piattaforma interna di Biotron S.p.A. per **Clienti**, **Siti**, **Contatti**, **Inventari** (con metadati e credenziali cifrate) e **Device**, con i moduli **Wiki**, **Manutenzione**, **Issue**, **Task di area**, **Drive**, **Contratti**, **Purchase Order**, **Audit log** e gli altri descritti in `PRODUCT.md`. Ai clienti gli stessi dati arrivano dal **Portal** (`frontend-portal/`).

- **Backend**: Django 5 + Django REST Framework + PostgreSQL 16 + Redis
- **Frontend**: React 19 + TypeScript (Vite) + MUI v7 — due app (`frontend/` Archie, `frontend-portal/` Portal) con una libreria comune in `shared/src/`
- **Runtime**: Docker Compose + Caddy (reverse proxy pubblico, TLS automatico) + nginx interno (static/media)

## Versione
- Current: **1.2.0** (aggiornata da `release-push`; `SPECTACULAR_SETTINGS["VERSION"]` in `backend/config/settings.py` e `version` in `frontend/package.json`)
- OpenAPI: `/api/schema/` (e `/api/docs/`)
- Health: `/api/health/` (backend) e `/healthz` (frontend)

---

## Accesso in sviluppo
Lo stack dev espone solo Caddy:
- Archie: `http://localhost/` (API in `/api/`, admin in `/admin/`)
- Portal: `http://localhost:8081/`

Backend, Postgres e Redis **non** hanno porte pubblicate sull'host.

---

## Quickstart (sviluppo)
Lo stack dev usa **sempre** i due file compose insieme: `docker-compose.yml` da solo non ha né `env_file` né Caddyfile.

```bash
cp .env.dev .env
DC="docker compose -f docker-compose.yml -f docker-compose.dev.yml"
$DC up -d --build
$DC exec backend python manage.py migrate
$DC exec backend python manage.py seed_defaults      # lookup + gruppi/permessi di base
$DC exec backend python manage.py createsuperuser
```

Le migrazioni non partono mai da sole all'avvio (`RUN_MIGRATIONS=0` in tutti i servizi): vanno lanciate a mano.

**Attenzione:** l'immagine `backend` contiene il codice (nessun bind mount). Dopo una modifica va ricostruita (`$DC up -d --build backend cron frontend`); per lanciare i test sul working tree montarlo esplicitamente:
```bash
$DC run --rm --no-deps -v ./backend:/app --entrypoint "" backend pytest -q
```

---

## Stack / cartelle
- `backend/` — progetto Django (`config/`), un'app per dominio, infrastruttura comune in `core/`
- `frontend/` — Archie (React+TS, Vite, MUI)
- `frontend-portal/` — Portal clienti
- `shared/src/` — componenti e API client comuni alle due app
- `deploy/` — Caddyfile dev e prod
- `nginx/` — config del `backend_nginx` interno (static/media, blocco dei file del Drive)
- `scripts/` — check locali, smoke test, archivio sicuro
- `docs/` — checklist, contratti applicativi, spec e piani (`docs/superpowers/`)
- `design-previews/` — anteprime HTML del restyle
- `data/` — cartella persistente per export/import (non DB)

Servizi compose: `caddy`, `frontend`, `frontend-portal`, `backend_nginx`, `backend`, `cron` (job di management in loop), `text2sql-worker` (Generatore SQL PACS), `db`, `redis`.

---

## Auth, CSRF e CORS (session-based)
L'autenticazione è **a sessione** (cookie). Il frontend usa `withCredentials` e invia il CSRF con l'header `X-CSRFToken` (default XSRF di axios).

### Endpoint auth
- `POST /api/auth/login/`
- `POST /api/auth/logout/`
- `GET  /api/auth/csrf/` (inizializza il cookie CSRF)
- `GET  /api/me/` (utente + permessi + profilo)
- `POST /api/me/change-password/`

---

## Soft delete + Restore
Le entità principali supportano soft delete (`deleted_at`) e ripristino:
- query param: `include_deleted=1` / `only_deleted=1`
- action: `POST /api/<resource>/<id>/restore/`
- bulk: `POST /api/<resource>/bulk_restore/` con body `{"ids":[...]}`
- se un parent necessario è ancora nel cestino il restore singolo risponde `409` con `{"detail": "<motivo>"}`; il bulk ripristina il resto e riporta i bloccati (`blocked`, `blocked_count`). Dettagli in `docs/contracts-and-policies.md`
- alias legacy per client vecchi: `/api/inventory/...` e `/api/custom-fields/...`

---

## Drive (file/folder)
Modulo “Drive” con ACL lato API.
⚠️ **Nginx blocca l'accesso diretto ai file del Drive** sotto `/api/media/drive/` e alle altre cartelle private di media (allegati Wiki e Issue, contratti, PO, note spese, WiFi dei device, …; elenco in `nginx/backend.conf`) per evitare bypass delle ACL: i file passano sempre dall'API.

---

## Note importanti (sicurezza / produzione)
- **Non esporre Postgres** pubblicamente.
- Impostare `DJANGO_SECRET_KEY` forte e `DJANGO_DEBUG=0`.
- Configurare `DJANGO_ALLOWED_HOSTS`, `DJANGO_CORS_ORIGINS` e `CSRF_TRUSTED_ORIGINS`.
- **Non usare** `CSRF_ALLOW_ALL_ORIGINS=1` fuori dal dev (è un bypass dell'Origin check; `settings.py` lo accetta solo con `DEBUG=1`).
- **Non impostare** `SESSION_COOKIE_DOMAIN` in produzione: condividerebbe il cookie fra `archie.biotron.it` e `portal.biotron.it`.
- Le credenziali sensibili (inventario, VPN, WiFi) sono cifrate at-rest con Fernet (`core/crypto.py`, `FIELD_ENCRYPTION_KEY` obbligatoria in prod). La lettura in chiaro passa da endpoint dedicati, è vincolata a permessi Django (`inventory.view_secrets`, `crm.view_vpn_secrets`, `device.view_wifi_secrets`) e finisce nell'Audit.
- **Portal**: la separazione tra clienti (tenant scoping) è applicata interamente lato server in base all'utente autenticato — nessun header o parametro client-side è un confine di sicurezza.

---

## Dev tips
```bash
DC="docker compose -f docker-compose.yml -f docker-compose.dev.yml"
$DC logs -f backend
$DC logs -f backend_nginx
$DC ps
curl -fsS http://localhost/api/health/
```

Il `Makefile` ha scorciatoie (`make logs-backend`, `make shell`, `make migrate`, `make smoke`, …) ma usa `docker compose` senza l'override dev: vanno bene i target che fanno `exec` su uno stack già avviato, non `make up` / `make rebuild` né `make health` (punta a porte che non esistono più).

---

## Check locali
```bash
./scripts/check.sh              # backend + frontend + npm audit
SKIP_AUDIT=1 ./scripts/check.sh
```

Cosa fa:
- **Backend** (dentro il container `backend`, compose dev): `pytest` + `mypy`
- **Frontend**: `eslint` + `tsc --noEmit` + `vitest` + `vite build` (prettier solo se il progetto ha lo script `format:check`)
- **Audit**: `npm audit` (fallisce solo sulle vulnerabilità **CRITICAL**)

⚠️ `scripts/check-frontend.sh` cerca ancora una cartella `frontend-auslbo` che non esiste (quella vera è `frontend-portal`): la seconda metà fallisce. Controllare `frontend-portal/` a mano.

Catena di verifica completa e baseline: vedi `CLAUDE.md`.

---

## Release / produzione
- Rilasci e changelog: skill `archie-release` (`.claude/skills/archie-release/SKILL.md`); toolchain in `/home/fede/scripts`, fuori dal repo
- Checklist pratica: `docs/release-checklist.md`
- In produzione: `docker-compose.prod.yml` + `.env.prod`. L'override prod aggiunge `FAIL_ON_PENDING_MIGRATIONS=1` (backend e cron non partono con migrazioni pendenti) e `DJANGO_RUN_DEPLOY_CHECK=1`; le migrazioni restano uno step esplicito di deploy
- Se cambia il Caddyfile: `up -d --force-recreate caddy`
- Contratti e policy applicative: `docs/contracts-and-policies.md`

## Licenza
TBD (interna/proprietaria finché non definita).
