# UI Standards (Progressive Enforcement)

This project follows a small set of UI conventions to keep the UX consistent and accessible.
New code follows them; existing code is updated when touched. The full design system
("Campo sterile": tokens, components, record window) is `frontend/DESIGN.md`.

## 1) Icon actions

### ✅ Use

- `ActionIconButton` (`shared/src/ui/ActionIconButton.tsx`, shared by Archie and the Portal)

Why:

- forces an accessible label (`aria-label`)
- always shows a tooltip
- keeps disabled tooltips working

### ❌ Avoid

- `IconButton` directly from `@mui/material`

This is a review rule: ESLint does not currently flag direct `IconButton` imports.

## 2) Record details

Open a record in the record window `RecordModal` (`frontend/src/ui/campo/RecordModal`): band header,
`RecordSection` panels, read-then-«Modifica» with one save bar (see `frontend/DESIGN.md › Record window`).
Shared pieces live in `ui/campo/RecordParts`, `ui/campo/RecordRows` and `features/records/`.
The legacy floating card (`ui/campo/FloatingDetail`) is kept only on the Moduli page, by choice;
the Drive uses its fixed side pane (`DriveDetail`).

## 3) Forms

Prefer consistent spacing and inline error messages (`helperText`).
Fields inside record windows use `RecordInput` / `RecordSelect` from `ui/campo/RecordParts`.

## 4) Colours

Read colours from the theme via `useTheme()` / theme tokens, never a static `theme` import or
hex values in pages. Sole exception: `pianoFerieShared.ts`.
