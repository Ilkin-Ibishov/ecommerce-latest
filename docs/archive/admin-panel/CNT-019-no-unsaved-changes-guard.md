# CNT-019: No unsaved-changes guard on Settings, Page editor and the Banner form

Status: fixed
Severity: low
Type: ux
Area: Settings, Page editor, Banners
Files: artifacts/store/src/pages/admin/SettingsPage.tsx:128-130, artifacts/store/src/pages/admin/PageEditorPage.tsx:358-363, artifacts/store/src/pages/admin/BannersPage.tsx:62, artifacts/store/src/pages/admin/BannersPage.tsx:194, artifacts/store/src/pages/admin/BannersPage.tsx:251

## Problem
These three forms hold edits in local state only. Leaving the page (sidebar link, back arrow in the
editor, browser back/close) or closing the banner modal (X / Cancel) throws the edits away without
asking. None of them tracks a dirty state or registers a `beforeunload` handler.

## Evidence
```tsx
// BannersPage.tsx:62
const closeModal = () => { setModal({ open: false, editing: null }); setError(""); };
// PageEditorPage.tsx:358-363 — back arrow is a plain <Link href="/admin/pages">
```
`grep -rn beforeunload artifacts/store/src/pages/admin` finds nothing for these pages.

## Impact
Lost work on the longest forms in the admin: page bodies, three-language settings. This makes the
data loss in CNT-004 worse.

## Fix
Add a small `useUnsavedChanges(dirty)` hook: register `beforeunload` while dirty, and confirm with
`useConfirm()` before an in-app navigation or modal close. Compute `dirty` by comparing with the
loaded snapshot.

## Acceptance
- Editing a setting and clicking another sidebar item asks for confirmation; Cancel stays on the page.
- Closing the browser tab with unsaved page-editor changes triggers the browser's leave prompt.

## Resolution
- Commit `b214f65`: added `artifacts/store/src/lib/hooks/useUnsavedChanges.ts` (registers `beforeunload` while dirty and intercepts in-app `/admin` link clicks + `confirmDiscard` via `useConfirm()`/`<ConfirmDialog>`) and wired it into `SettingsPage.tsx`, `PageEditorPage.tsx`, and `BannersPage.tsx` modal close/cancel.
- Test: `useUnsavedChanges registers beforeunload and confirms discard only when dirty (CNT-019, CAT-029)` in `artifacts/store/src/__tests__/round-d-a11y-ux.test.ts`.
