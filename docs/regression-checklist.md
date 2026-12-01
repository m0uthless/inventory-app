# Regression checklist

## One-command smoke suite

Quick suite:

```bash
./scripts/smoke.sh quick
```

Full suite:

```bash
./scripts/smoke.sh full
```

Equivalent Make targets:

```bash
make smoke-quick
make smoke
```

Both run `pytest` with `docker compose exec backend`, i.e. against the code baked into the **last built image**: rebuild the dev stack first (`docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build backend`) or the suite tests stale code.

## Backend automated checks covered by the smoke suite

The full suite runs these targeted tests:

```bash
cd backend
pytest \
  config/tests/test_auth_session_contracts.py \
  config/tests/test_search_contracts.py \
  wiki/tests/test_render_and_revision_contracts.py \
  core/tests/test_restore_response_contracts.py \
  inventory/tests/test_secrets_contracts.py \
  maintenance/tests/test_plan_list_contract.py \
  audit/tests/test_metadata_masking.py \
  config/tests/test_public_status_contracts.py
```

Recommended focused suites after touching the related areas:

```bash
cd backend
pytest core/tests/test_restore_actions_mixin.py core/tests/test_restore_dependency_policy.py -q
pytest crm/tests/test_contact_integrity.py crm/tests/test_site_contracts.py -q
pytest inventory/tests/test_list_contracts.py inventory/tests/test_secrets_contracts.py -q
pytest maintenance/tests/test_custom_fields_validation.py -q
```

## Frontend automated checks

Unit tests + build locally (same chain for `frontend-portal/`; baselines in `CLAUDE.md`):

```bash
cd frontend
npm ci
npx tsc -b --force
npm run build
npm run lint
npx vitest run
```

Equivalent Make target:

```bash
make test-frontend
```

## Manual smoke checks

### Auth
- Open login page.
- Verify invalid credentials show the expected error.
- Verify valid credentials redirect to dashboard.
- Verify logout returns to login and protected routes are blocked.
- Verify login page loads version + public stats without console/API errors.

### Search
- Search for a customer, site, contact, inventory, maintenance plan and wiki page.
- Verify each result opens the expected module or record window.
- Verify the Ctrl K search window: grouped results, app pages, «Nuovo…» actions, recent searches.
- Verify issues are found by number (#41) and title only when visible for the user's area.
- Verify empty search does not show stale results.
- Verify Drive results only appear for users allowed by group ACL.
- Verify Drive ACL is inherited: a subfolder with no ACL of its own, nested
  inside a group-restricted folder, is NOT visible to users outside that
  group (VER-002, 0.9.1).

### Wiki
- Open a page containing formatted content.
- Verify render looks correct in view mode.
- Edit a page, save it, open revisions and restore a previous revision.
- Verify restored content is shown in both the record window and the page view.
- Open an attachment preview/download as an authenticated user.

### Trash / Restore
- Soft-delete one customer and one inventory.
- Restore them from Trash and verify list + record window state.
- Try restore on a child item while its parent is still deleted and verify the blocked message.
- Retry bulk restore with mixed valid/invalid ids and verify the response distinguishes restored vs blocked entries.
- Verify both canonical and legacy restore endpoints behave identically where legacy support is still documented.

### Inventory secrets
- Open an inventory with a user that has `inventory.view_secrets`: the detail payload carries only `secrets_set`; «Mostra»/«Copia» call `GET /api/inventories/<id>/secrets/` and an Audit event «Password letta» appears (field names, never values).
- Repeat with a user without `inventory.view_secrets` and verify «Mostra» is not offered and `/secrets/` answers `403`.
- Attempt to update a password field without `inventory.view_secrets` and verify the API rejects it.
- Edit an inventory leaving a password empty and verify it stays unchanged; use «Togli la password» and verify it is cleared.
- Same checks for the customer VPN password (`/api/customers/<id>/vpn/?reveal=1`, `crm.view_vpn_secrets`).

### CRM integrity
- Create or update a contact with a site from another customer and verify the API rejects it.
- Open site detail and verify `province` and `country` are present in the payload/UI.

### Maintenance + custom fields
- Create or edit a maintenance plan with typed custom fields.
- Verify invalid numeric values return `400`.
- Verify friendly aliases are canonicalized to the stored key.

### Audit
- Trigger an action that writes audit metadata (login failure, update, bulk action).
- Open the audit event window and verify metadata is shown.
- Verify sensitive query params and tokens are masked.
