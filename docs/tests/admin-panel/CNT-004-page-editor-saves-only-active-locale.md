# CNT-004: Page editor saves only the active language tab; edits in other tabs are silently lost

Status: fixed
Severity: high
Type: bug
Area: Page editor
Files: artifacts/store/src/pages/admin/PageEditorPage.tsx:188-208, artifacts/store/src/pages/admin/PageEditorPage.tsx:294-306

## Problem
The editor keeps AZ/RU/EN translations in state and lets the user switch tabs freely, but
`handleSave` PUTs only `currentTranslations[activeLocale]`. A user who edits the AZ text, switches to
RU, edits it and clicks Save persists only RU. The AZ edits stay in memory until the user navigates
away, and then they are gone.

## Evidence
```ts
// PageEditorPage.tsx:294-296
// Save the active locale's translation
const tr = currentTranslations[activeLocale];
await adminJson(apiUrl(`/admin/pages/${targetPageId}/translations/${activeLocale}`), { method: "PUT", ... });
```
`switchLocale` (188-208) copies editor HTML into state for the tab being left, so the UI suggests
the work is kept. The success toast names only one locale, and nothing warns that other tabs have
unsaved changes.

## Impact
Shop owners lose translated page text (delivery, returns, terms pages) without any warning.

## Fix
In `handleSave`, PUT every locale whose translation changed since load (track a per-locale dirty flag
set in `updateField`/`switchLocale`), or at least every locale with a non-empty title. Alternatively,
mark tabs with unsaved changes and block navigation (see CNT-019).

## Acceptance
- Edit AZ, switch to RU, edit, Save: both AZ and RU are persisted (verify by reloading the editor).
- A locale with no title and no content is not created as an empty translation.

## Resolution
- **Commit:** `45530cb`
- **Changes:** Updated `artifacts/store/src/pages/admin/PageEditorPage.tsx` to snapshot initial translations per locale on load, normalize empty TipTap HTML (`<p></p>` / `<p><br></p>`), compute all edited non-empty locales via `getLocalesToSave()`, validate that every edited locale has a non-empty title, and `PUT /admin/pages/:id/translations/:locale` for every edited locale in `handleSave` while skipping untouched/empty locales. Also fixed the stale `slug` state read on new-page creation and removed TipTap `setContent` from inside a React state updater.
- **Tests:** `artifacts/store/src/__tests__/cnt-004-page-editor-save.test.ts` (2 tests, including editing AZ + RU and peeking at empty EN in a single Save).
