# Contracts and policies baseline

Allineato alla v1.2.0 (2026-11-21). Questo documento raccoglie i contratti applicativi considerati baseline del progetto (nati con le patch 28-36 della 0.5.x e aggiornati da allora). Se cambi uno di questi comportamenti, aggiorna anche test, UI e changelog.

## 1. Restore policy

### Endpoint canonici
- `POST /api/<resource>/<id>/restore/`
- `POST /api/<resource>/bulk_restore/` con body `{"ids": [1, 2, 3]}`

### Compatibilita legacy temporanea
Sono ancora accettati anche questi alias:
- `/api/inventory/<id>/restore/`
- `/api/inventory/bulk_restore/`
- `/api/custom-fields/<id>/restore/`
- `/api/custom-fields/bulk_restore/`

Questi alias esistono solo per compatibilita con client/test piu vecchi. I path di riferimento restano quelli pluralizzati del router (`/api/inventories/...`, `/api/custom-field-definitions/...`).

### Restore bloccato
Il restore singolo deve restituire `409` quando manca ancora un parent necessario. Esempi:
- `Site` bloccato se il `Customer` e ancora deleted
- `Contact` bloccato se `Customer` o `Site` sono deleted
- `Inventory` bloccato se `Customer` o `Site` sono deleted
- `MaintenancePlan` bloccato se il `Customer` e deleted

Il motivo viene da `core/restore_policy.py` (`get_restore_block_reason`), in italiano e leggibile dall'utente. Payload del caso bloccato:

```json
{
  "detail": "Il cliente collegato è ancora nel cestino. Ripristina prima il cliente."
}
```

### Bulk restore
Il bulk restore non deve fallire in modo binario se una parte degli elementi e bloccata. Deve distinguere chiaramente tra:
- elementi ripristinati
- elementi bloccati

Shape minima attesa:

```json
{
  "restored": [10, 11],
  "count": 2,
  "blocked": [
    {"id": 12, "reason": "Il cliente collegato è ancora nel cestino. Ripristina prima il cliente."}
  ],
  "blocked_count": 1
}
```

## 2. Inventory secrets

I campi secrets supportati sono:
- `os_pwd`
- `app_pwd`
- `vnc_pwd`

Regole baseline (dalla 1.2.0):
- in list non compaiono
- nemmeno il detail contiene i valori: espone solo `secrets_set` (quali password sono impostate)
- i valori in chiaro si leggono solo da `GET /api/inventories/<id>/secrets/` con `inventory.view_secrets` (altrimenti `403`); ogni lettura scrive nell'Audit un evento `view_secret` con i nomi dei campi, mai i valori
- anche la scrittura/modifica di questi campi richiede `inventory.view_secrets`; un tentativo senza quel permesso risponde `403`
- in update un campo password vuoto vuol dire «invariata»; per svuotarla serve l'azione esplicita «Togli la password»

Stessa logica per la password VPN dei clienti: il GET di `/api/customers/<id>/vpn/` dice solo `has_password`; il valore arriva con `?reveal=1` e `crm.view_vpn_secrets`, e la lettura finisce nell'Audit (`view_secret`).

## 3. CRM integrity

Per i `Contact` vale questo vincolo: il `site` selezionato deve appartenere allo stesso `customer` del contatto.

Quindi create e partial update devono restituire `400` se il pairing `customer/site` e incoerente.

Per il dettaglio `Site`, `province` e `country` fanno parte del contratto esposto al frontend.

## 4. Custom fields normalization

La normalizzazione dei `custom_fields` e baseline su almeno queste entita:
- `Customer`
- `Site`
- `Inventory`
- `MaintenancePlan`

Comportamenti attesi:
- validazione coerente per `string`, `number`, `bool`, `date`, `select`, `multiselect`
- alias user-friendly canonicalizzati sulla chiave definita (`service_window`, ecc.)
- valori invalidi per campi tipizzati devono restituire `400`

## 5. Public status endpoints

Endpoint pubblici supportati:
- `GET /api/health/`
- `GET /api/system-stats/`
- `GET /healthz` (frontend nginx)

La `version` è `SPECTACULAR_SETTINGS["VERSION"]` (override con `APP_VERSION`). Con il DB irraggiungibile `status` diventa `degraded` e `database` `error`.

Shape minima `GET /api/health/`:

```json
{
  "status": "ok",
  "database": "ok",
  "version": "1.2.0"
}
```

Shape minima `GET /api/system-stats/`:

```json
{
  "inventory_count": 142,
  "uptime": "3d 4h",
  "version": "1.2.0"
}
```

## 6. Note operative

Quando tocchi una di queste aree, aggiorna almeno:
- `CHANGELOG.md`
- `docs/regression-checklist.md`
- `docs/release-checklist.md`
- i test contrattuali coinvolti
