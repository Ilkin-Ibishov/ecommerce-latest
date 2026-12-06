# CNT-017: Settings, page editor and shared admin controls show hardcoded English (and AZ-only titles)

Status: fixed
Severity: medium
Type: i18n
Area: Settings, Pages, Page editor, Comments, shared admin components
Files: artifacts/store/src/pages/admin/settings/IdentityContactTab.tsx:111-275, artifacts/store/src/pages/admin/settings/TypographyTab.tsx:121, artifacts/store/src/pages/admin/settings/TypographyTab.tsx:129, artifacts/store/src/pages/admin/settings/TypographyTab.tsx:134, artifacts/store/src/pages/admin/settings/validate-settings.ts:42-96, artifacts/store/src/pages/admin/SettingsPage.tsx:57, artifacts/store/src/pages/admin/SettingsPage.tsx:62, artifacts/store/src/components/admin/page-editor/EditorToolbar.tsx:12, artifacts/store/src/components/admin/page-editor/EditorToolbar.tsx:19, artifacts/store/src/components/admin/page-editor/EditorToolbar.tsx:21, artifacts/store/src/pages/admin/PagesPage.tsx:32, artifacts/store/src/pages/admin/PagesPage.tsx:47, artifacts/store/src/pages/admin/PagesPage.tsx:81, artifacts/store/src/pages/admin/PagesPage.tsx:107, artifacts/store/src/pages/admin/PagesPage.tsx:125, artifacts/store/src/pages/admin/PagesPage.tsx:201, artifacts/store/src/pages/admin/PageEditorPage.tsx:122, artifacts/store/src/pages/admin/PageEditorPage.tsx:176, artifacts/store/src/pages/admin/CommentsPage.tsx:155, artifacts/store/src/components/admin/ConfirmDialog.tsx:19-20, artifacts/store/src/components/admin/LocaleSwitcher.tsx:10-23, artifacts/store/src/components/admin/Pagination.tsx:27-58, artifacts/store/src/pages/admin/AdminSetupPage.tsx:31

## Problem
`artifacts/store/AGENTS.md` requires every visible string to go through `t()`. In this area:
- `IdentityContactTab.tsx` does not import `useI18n` at all. All section titles ("Store Name",
  "Contact Information", "Social Links", "Working Hours", "Footer Text") and every field label are
  English literals.
- `TypographyTab.tsx`: "Typography", "Heading Font", "Body Font".
- `validate-settings.ts`: every validation message is an English template string.
- `SettingsPage.tsx:57`: colour labels are the raw keys (`primary`, `muted`), and the `aria-label`
  "… color preview" is English.
- `EditorToolbar.tsx`: `window.prompt("Enter URL:")`, "Enter image URL:", "Enter alt text:".
- `PagesPage.tsx` / `PageEditorPage.tsx`: toast title `"Error"`, "Page not found", aria-label
  "Toggle published for …".
- Content titles are always resolved in `"az"`, whatever the admin's locale:
  `PagesPage.tsx:32` (`getTranslatedField(..., "az", "title", "Untitled")`) and `CommentsPage.tsx:155`.
- Shared components: `ConfirmDialog` defaults "Confirm"/"Cancel", `LocaleSwitcher` labels/aria,
  `Pagination` aria-labels "Pagination", "Previous page", "Page N", "Next page".
- `AdminSetupPage.tsx:31` shows the server's raw error (`Forbidden`, `invalid_phone`).

## Evidence
```tsx
// IdentityContactTab.tsx:111-113
<SectionCard title="Store Name">
  <InputField label="Store Name (AZ)" ...
// EditorToolbar.tsx:12
const href = window.prompt("Enter URL:");
```

## Impact
Azerbaijani- and Russian-speaking shop owners get a half-English settings screen and English error
messages, in a product whose UI is otherwise localised.

## Fix
Add keys under `Admin.Settings.*`, `Admin.PageEditor.*`, `Admin.Common.*` to `az.ts`, `ru.ts`, `en.ts`
(skill `locale-key-add`), and replace the literals. Have `validateSettings` return message keys, not
sentences. Resolve content titles with the admin's `locale` from `useI18n()`.

## Acceptance
- With the admin locale set to `az`, the Settings Identity tab, the validation messages and the editor prompts are in Azerbaijani.
- The `i18n-consistency` test passes with the new keys.

## Resolution
Settings tabs, validation messages (`validateSettings` returns keys, optional `t`), colour labels, typography, page editor toolbar prompts, PagesPage, CommentsPage, ConfirmDialog defaults, LocaleSwitcher and Pagination aria-labels use `Admin.*` keys.

Commit `7dd400e`. Test: `i18n-round-e-admin-strings.test.ts` (offline Vitest).
