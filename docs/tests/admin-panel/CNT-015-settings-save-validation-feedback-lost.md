# CNT-015: Settings save drops validation feedback: silent no-op, discarded colours, hidden server errors

Status: open
Severity: medium
Type: ux
Area: Settings (`/admin/settings`)
Files: artifacts/store/src/pages/admin/SettingsPage.tsx:136-144, artifacts/store/src/pages/admin/SettingsPage.tsx:152-161, artifacts/store/src/pages/admin/SettingsPage.tsx:174-177, artifacts/store/src/pages/admin/settings/IdentityContactTab.tsx:148, artifacts/store/src/pages/admin/settings/validate-settings.ts:10, artifacts/store/src/pages/admin/settings/validate-settings.ts:50-52, artifacts/store/src/pages/admin/settings/DeliveryTab.tsx:131-137, artifacts/api-server/src/routes/site-settings.ts:252-263

## Problem
Four separate paths lead to a Save that does not do what the owner expects, and none of them says
why:
1. **Silent no-op.** Client validation errors are rendered only inside the Identity tab. If the error
   is there but the owner is on another tab, `handleSave` sets `errors`, tries to `scrollIntoView` an
   element that is not mounted, and returns. Nothing visible happens.
2. **Placeholder contradicts the validator.** The phone placeholder is `+994 XX XXX XX XX`, but
   `PHONE_REGEX = /^[0-9+]*$/` rejects spaces. Typing in the suggested format triggers case 1.
3. **Invalid colours are dropped, then "Saved".** A colour hex that is not 6 digits (e.g. half-typed
   or cleared) is skipped, and the old colour is kept. The success banner still appears.
4. **Server details discarded.** The API returns `{ error: "Validation failed", details: {...} }`.
   The page shows only `err.error`, so the owner sees "Validation failed" with no field. The Delivery
   tab accepts a threshold of `0`, which the server rejects (`val <= 0`).

## Evidence
```ts
// SettingsPage.tsx:153-160
if (Object.keys(validationErrors).length > 0) { setErrors(validationErrors); ... el?.scrollIntoView(...); return; }
// SettingsPage.tsx:137-143 — only /^[0-9a-fA-F]{6}$/ hexes are copied into updatedColors
// SettingsPage.tsx:175-176
setErrorMsg(err.error || t("Admin.Settings.saveFailed"));
// site-settings.ts:255 — free_delivery_threshold_azn: val <= 0 rejected
```

## Impact
The owner thinks colours, contact details or delivery prices were saved when they were not, or
clicks Save repeatedly with no response. Wrong delivery pricing reaches customers.

## Fix
In `handleSave`: if errors exist, switch to the tab that owns the first error field and show
`errorMsg`. Treat an invalid colour as a validation error instead of skipping it. Render
`details` (field → message) from a 400 response. Make the phone placeholder match the rule (or let the
rule accept spaces and strip them). Give the threshold input `min="0.01"` with matching client
validation.

## Acceptance
- With a phone error and the Delivery tab active, Save switches to Identity and shows the error.
- Clearing a colour field and saving shows an error, not "Saved".
- A server 400 shows which field failed.
