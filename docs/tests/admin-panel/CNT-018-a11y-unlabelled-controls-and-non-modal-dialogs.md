# CNT-018: Unlabelled form controls, icon-only buttons and non-accessible dialogs across content/settings/users

Status: fixed
Severity: medium
Type: a11y
Area: Banners, Comments, Audit, Users, Settings, shared ConfirmDialog
Files: artifacts/store/src/components/admin/ConfirmDialog.tsx:32-71, artifacts/store/src/pages/admin/BannersPage.tsx:170-181, artifacts/store/src/pages/admin/BannersPage.tsx:189-194, artifacts/store/src/pages/admin/CommentsPage.tsx:160-165, artifacts/store/src/pages/admin/CommentsPage.tsx:180-190, artifacts/store/src/pages/admin/AuditPage.tsx:137-166, artifacts/store/src/components/admin/AddStaffModal.tsx:76-107, artifacts/store/src/pages/admin/SettingsPage.tsx:18-31, artifacts/store/src/pages/admin/SettingsPage.tsx:57-75, artifacts/store/src/pages/admin/settings/IdentityContactTab.tsx:31-32, artifacts/store/src/pages/admin/settings/IdentityContactTab.tsx:60-61, artifacts/store/src/pages/admin/settings/DeliveryTab.tsx:56-74

## Problem
- **ConfirmDialog** (used for every destructive action) renders a plain `<div>`: no `role="dialog"`/
  `alertdialog`, no `aria-modal`, no `aria-labelledby`. Focus is not moved into it or trapped, so
  keyboard and screen-reader users stay on the page behind it.
- **Banner modal** is a hand-rolled overlay with the same gaps, and it also has no Escape handling.
- **Icon-only buttons** without an accessible name: banner edit/delete (`BannersPage.tsx:174-181`;
  only the toggle has a `title`), comment approve/delete (`title` only).
- **Labels not tied to inputs** (no `htmlFor`/`id`, and the input is not nested): AddStaffModal (name,
  phone, role), Audit date filters (and the action `<select>` has no label at all), Settings colour
  fields, every `InputField`/`TextAreaField` in IdentityContactTab, Delivery fee/threshold. Comment
  selection checkboxes have no label.
- Settings tabs are plain buttons with no `role="tab"`/`aria-selected`.

## Evidence
```tsx
// ConfirmDialog.tsx:46-48
return createPortal(<div className="fixed inset-0 z-50 flex items-center justify-center">
  <div className="fixed inset-0 bg-black/50" onClick={onCancel} />
  <div className="relative bg-card ..."> <h3 ...>{title}</h3>
// AddStaffModal.tsx:76-77
<label className="text-xs font-medium text-foreground">{t("Admin.Users.fullName")}</label>
<input type="text" value={fullName} ... />
```

## Impact
Keyboard-only and screen-reader users cannot reliably confirm or cancel destructive actions, cannot
tell what a field is for, and cannot use the icon buttons.

## Fix
Rebuild `ConfirmDialog` and the banner modal on the existing `@/components/ui/dialog` (Radix, already
used by `AddStaffModal`) or the native `<dialog>` with `showModal()`. Both give focus trapping, Escape
and modal semantics. Add `aria-label` from `t()` to the icon buttons. Wrap inputs in their `<label>` or
add `htmlFor`/`id` (`useId()`).

## Acceptance
- Opening a delete confirmation moves focus into the dialog; Tab cycles inside it; Escape closes it.
- axe (or Playwright `getByLabel`) finds a label for every input on Settings, Users "Add staff", Audit and Banners.

## Resolution
- Commit `b214f65`:
  - `ConfirmDialog.tsx`: rebuilt on `@/components/ui/dialog` (`Dialog`, `DialogContent`, `DialogHeader`, `DialogTitle`, `DialogDescription`).
  - `BannersPage.tsx`: rebuilt banner modal on native `<dialog>` (`showModal()`) with `htmlFor`/`id` labels and added `aria-label` to toggle/edit/delete icon buttons.
  - `CommentsPage.tsx`: added `aria-label` to selection checkboxes and approve/unapprove/delete buttons.
  - `AuditPage.tsx`: paired `htmlFor`/`id` on date filter labels.
  - `AddStaffModal.tsx`: paired `htmlFor`/`id` on full name, phone, and role fields.
  - `SettingsPage.tsx`, `IdentityContactTab.tsx`, `DeliveryTab.tsx`: added `role="tablist"`/`role="tab"`/`aria-selected` on settings tabs and paired `htmlFor`/`id` on color, identity/contact, and delivery inputs.
- Test: `ConfirmDialog exposes dialog semantics and closes on Escape (CNT-018)` in `artifacts/store/src/__tests__/round-d-a11y-ux.test.ts`.
