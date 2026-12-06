# CNT-014: The shop owner cannot set the logo or favicon: the API exists but no admin UI calls it

Status: fixed
Severity: medium
Type: business
Area: Settings (`/admin/settings`)
Files: artifacts/api-server/src/routes/site-settings.ts:369-383, artifacts/store/src/pages/admin/SettingsPage.tsx:223-271, artifacts/store/src/components/storefront/Header.tsx:110-112, artifacts/store/src/components/storefront/Footer.tsx:57, artifacts/store/src/lib/settings/ThemeApplier.tsx:20

## Problem
`POST /site-settings/upload/logo` and `/upload/favicon` are implemented, and the storefront header,
footer and `ThemeApplier` render `logo_url` / `favicon_url`. But none of the four settings tabs
(Branding, Identity, Typography, Delivery) has an upload control. A search of `artifacts/store/src`
for `upload/logo` and `upload/favicon` finds no caller.

## Evidence
`grep -rn "upload/logo\|upload/favicon" artifacts/store/src` returns nothing.
`SettingsPage.tsx:230-245`: the Branding tab contains only the colour palette.

## Impact
Every shop shows its text name instead of its logo, and the default favicon, unless someone edits the
database by hand. That is a basic branding gap for a product sold to multiple shops.

## Fix
Add a logo and a favicon field to the Branding tab. Use a native `<input type="file" accept=…>`, POST
`FormData` with `adminFetch` (as `BannersPage.handleImageUpload` does), show the current image, and
update `settings.logo_url`/`favicon_url` from the response. This depends on CNT-001 being fixed first.

## Acceptance
- An admin can upload a logo from `/admin/settings`; the storefront header shows it after reload.
- Same for the favicon.

## Resolution
Closed 2026-12-06 in Round C. Added logo and favicon upload sections (`POST /site-settings/upload/logo` and `/favicon` via multipart `FormData`), live image previews, error reporting, and i18n copy (`az.ts`/`ru.ts`/`en.ts`) on the Branding tab of `SettingsPage.tsx`. Verified in `artifacts/store/src/__tests__/cnt-012-014-021.test.ts`.
