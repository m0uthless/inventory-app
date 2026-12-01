# Release checklist

## 1. Preparazione configurazione

In produzione la configurazione sta in `.env.prod` (caricato da `docker-compose.prod.yml`); in sviluppo `cp .env.dev .env`. Il flusso di rilascio (changelog, tag, push su `main`, `prod-sync`) è descritto nella skill `archie-release`.

Verificare almeno questi valori prima del deploy:
- versione: `SPECTACULAR_SETTINGS["VERSION"]` in `backend/config/settings.py` e `version` in `frontend/package.json` allineate alla release (`APP_VERSION` nell'env è solo un override: se presente in `.env.prod` va aggiornato o tolto)
- `DJANGO_DEBUG=0` in produzione
- `DJANGO_ALLOWED_HOSTS` valorizzato con host/IP reali
- `DJANGO_CORS_ORIGINS` e `CSRF_TRUSTED_ORIGINS` coerenti con il reverse proxy
- `FIELD_ENCRYPTION_KEY` persistente e salvata fuori dal repo
- `SESSION_COOKIE_DOMAIN` **non** impostato e `CSRF_ALLOW_ALL_ORIGINS` assente
- `OLLAMA_URL` solo se il Generatore SQL PACS è acceso

## 2. Avvio stack

```bash
# sviluppo
cp .env.dev .env
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build

# produzione
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

## 3. Backend post-deploy

```bash
DC="docker compose -f docker-compose.yml -f docker-compose.prod.yml"
$DC exec backend python manage.py migrate
$DC exec backend python manage.py seed_defaults       # solo al primo deploy o se cambiano lookup/gruppi base
$DC exec backend python manage.py createsuperuser     # solo al primo deploy
```

Le migrazioni non partono mai da sole (`RUN_MIGRATIONS=0` in tutti i servizi) e in produzione `FAIL_ON_PENDING_MIGRATIONS=1` impedisce a `backend` e `cron` di partire con migrazioni pendenti: `migrate` è sempre uno step esplicito. Il `collectstatic` invece parte all'avvio del `backend` (`RUN_COLLECTSTATIC=1` di default).

Dopo il deploy:
- eseguire i passi «**Dopo il deploy**» della versione nel `CHANGELOG.md` (permessi ai gruppi, impostazioni, moduli da spegnere, servizi da ricreare);
- se è cambiato il Caddyfile: `$DC up -d --force-recreate caddy`;
- se è cambiata la config nginx o il comando del cron: ricreare `backend_nginx` / `cron`.

## 4. Acceptance rapida

```bash
# in dev, prima del rilascio (pytest dentro il container backend)
COMPOSE="docker compose -f docker-compose.yml -f docker-compose.dev.yml" ./scripts/smoke.sh quick

# in produzione, dopo il deploy
curl -fsS https://archie.biotron.it/api/health/
```

Controlli minimi consigliati prima di dichiarare la release pronta:
- login/logout e caricamento stats pubbliche nella pagina di login
- ricerca globale con deep-link funzionante
- restore singolo e bulk dal Trash, inclusi casi bloccati con parent ancora deleted
- «Mostra»/«Copia» e update delle password Inventory e VPN con e senza i permessi dedicati, e la voce «Password letta» nell'Audit
- create/edit `Contact` con validazione coerente `customer/site`
- custom fields su Customer/Site/Inventory/Maintenance con alias canonicalizzati e type-check corretto
- apertura Wiki e restore revisione

## 5. Contratti applicativi da non rompere

Riferimento esteso: `docs/contracts-and-policies.md`.

Punti chiave:
- `POST /api/<resource>/<id>/restore/` deve restituire `409` quando il parent richiesto e ancora eliminato.
- `POST /api/<resource>/bulk_restore/` deve distinguere tra elementi ripristinati e bloccati (`restored`, `count`, `blocked`, `blocked_count`).
- Le password Inventory non arrivano col dettaglio: si leggono da `GET /api/inventories/<id>/secrets/` e si scrivono solo con `inventory.view_secrets`.
- Gli alias legacy `/api/inventory/...` e `/api/custom-fields/...` esistono solo per retrocompatibilita con client/test piu vecchi: i path canonici restano quelli pluralizzati del router.

## 6. Hardening produzione

- Tenere `DJANGO_DEBUG=0`.
- Non esporre Postgres all'esterno della rete Docker.
- Attivare HTTPS sul reverse proxy pubblico prima di alzare `DJANGO_SECURE_SSL_REDIRECT` e HSTS.
- Lasciare `DJANGO_RUN_DEPLOY_CHECK=1` (già impostato da `docker-compose.prod.yml`) o eseguire `python manage.py check --deploy`.
- Fare backup regolari del database e della `FIELD_ENCRYPTION_KEY`.

## 7. Osservabilita minima

Endpoint pubblici utili:

- `GET /api/health/` → stato backend + database
- `GET /api/system-stats/` → statistiche login page
- `GET /healthz` → liveness frontend nginx

Con Docker Compose puoi verificare lo stato dei container con:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
```
