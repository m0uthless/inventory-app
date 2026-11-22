---
name: archie-release
description: ARCHIE release, changelog and delivery workflow — use when writing CHANGELOG entries, preparing a release (release-save / release-push) or publishing a change to the dev stack.
---

# ARCHIE release & versioning workflow

Keep a Changelog + Semantic Versioning. The release toolchain (`release-save.sh`, `release-push.sh`, `fix-save.sh`, `fix-push.sh`, `status.sh`, `archie-dev-common.sh`) lives **outside this repo**, at `/home/fede/scripts` on the dev machine (`poseidon`) — it is not checked in and Claude Code won't see it by scanning the repo. `prod-sync.sh` is not there: it runs **on the prod server** (`archie`), after `release-push`/`fix-push`.

- `release-push.sh`'s `normalize_category()` requires **English section headers** (`Added`/`Changed`/`Fixed`/`Security`) — never write Italian headers (Sicurezza/Migliorie/Corretti). Entry text stays in Italian.
- All new changelog content goes under `## [Unreleased]` — never write a version header directly into the file; the release script promotes `[Unreleased]` to a version on release.
- Production steps that a release needs (migrations, permissions to assign to groups, settings, modules to switch off, services to recreate) go in a **«Dopo il deploy»** paragraph inside the release's entries, so `docs/release-checklist.md` can point to it.
- The version lives in two places, both bumped at release time: `SPECTACULAR_SETTINGS["VERSION"]` in `backend/config/settings.py` and `version` in `frontend/package.json` (plus `Current: **x.y.z**` in `README.md`, whose label the script matches literally); `update_version_files` in `archie-dev-common.sh` bumps all three.
- Work happens on `develop`; never commit to `main` directly — the release scripts merge and tag.
- Flow: implement → run the full verification chain in `CLAUDE.md` → rebuild the dev stack (`docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build backend cron frontend`, plus `frontend-portal` / `text2sql-worker` when touched) → `release-save` → `release-push` → `prod-sync.sh` on the prod server → the «Dopo il deploy» steps.

### No delivery zips

Fede does not want delivery zip packages any more: every change is published to the dev stack instead. (The old `archie-xxxxxxx-NN.zip` convention is retired; if a project archive is ever needed for third parties, use `scripts/make-safe-archive.sh`, never `zip -r` on the working tree.)
