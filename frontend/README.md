# frontend — ARCHIE

The internal staff app (React 19 + TypeScript + Vite + MUI v7). The customer Portal is `../frontend-portal/`; components and the API client shared by both apps live in `../shared/src/` (alias `@shared`).

## Scripts

```bash
npm ci
npx tsc -b --force   # type check
npm run build        # tsc -b + vite build
npm run lint         # eslint
npx vitest run       # unit tests (npm run test for watch mode)
npm run gen:api      # regenerate src/api/generated.ts from the OpenAPI schema
```

Baselines for lint and tests, and how to dump the OpenAPI schema from the dev stack for `gen:api`, are in the root `CLAUDE.md`.

## Running it

The app is served by the Docker stack (`frontend` service behind Caddy): in dev it is `http://localhost/`, after `docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build frontend`. `npm run dev` has no proxy for `/api`, so on its own it cannot reach the backend.

## Conventions

- Design system «Campo sterile»: `DESIGN.md`; product context: `../PRODUCT.md`; UI rules: `../docs/ui-standards.md`.
- Colours only through `useTheme()` / theme tokens — never `import { theme } from '../theme'` at module level (exception: `pianoFerieShared.ts`).
- Records open in `ui/campo/RecordModal`.
- Switchable modules are registered in `src/modules/moduleRegistry.ts` (keys must match `backend/core/modules.py`).
