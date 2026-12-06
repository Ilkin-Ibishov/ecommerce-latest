# CAT-026: Brand form shows "Brand name already exists" for an empty name and "Invalid logo URL" for network errors

Status: fixed
Severity: low
Type: ux
Area: Admin > Brands > Add / Edit brand
Files: artifacts/store/src/pages/admin/BrandsPage.tsx:326, artifacts/store/src/pages/admin/BrandsPage.tsx:365, artifacts/store/src/pages/admin/BrandsPage.tsx:375, artifacts/api-server/src/routes/admin/brands-management.ts:38

## Problem
Client validation reports an empty name as `Admin.Brands.nameExists` ("Brand name already exists"). An unclassified 400 and any thrown error (network failure, invalid JSON) are shown under the name field as `Admin.Brands.invalidUrl` ("Invalid logo URL"). The duplicate-name check on the server uses `ilike` with the raw name, so names containing `%` or `_` match other brands as wildcards and are rejected as duplicates.

## Evidence
- `BrandsPage.tsx:326-328`: `if (!trimmedName || ...) errors.name = t("Admin.Brands.nameExists");`.
- `BrandsPage.tsx:365`: `setFieldErrors({ name: data.error || t("Admin.Brands.invalidUrl") })`.
- `BrandsPage.tsx:374-375`: `catch { setFieldErrors({ name: t("Admin.Brands.invalidUrl") }); }`.
- `BrandsPage.tsx:368`: the fallback `Request failed (${res.status})` is an untranslated literal.
- `brands-management.ts:38` and `:173`: `.ilike("name", body.name)` with no escaping.

## Impact
The owner gets misleading messages and cannot tell a missing name, a bad URL and a lost connection apart. Brand names with `_`, such as `B_Brand`, can be falsely rejected.

## Fix
Add a "name required" key and use it for empty names. Show a generic translated "save failed, try again" message for network and unknown errors, not under a specific field. Escape `%`, `_` and `\` before `ilike` in both handlers, or compare `lower(name)` with `eq`.

## Acceptance
- An empty name shows "name is required".
- Offline save shows a generic error, not "Invalid logo URL".
- Creating `A_B` when `AxB` exists succeeds.

## Resolution
Fixed 2026-12-06 in Round A (`2ac6140`). Added `Admin.Brands.nameRequired` and `Admin.Brands.saveFailed` across `az.ts`/`en.ts`/`ru.ts`, updated `BrandsPage.tsx` to use `nameRequired` for empty names, render `saveFailed` in a `role="alert"` modal banner for network/unknown errors (with `<label htmlFor>`, `aria-invalid`, and `aria-describedby`), and added `escapeLikeExact` (`\\`, `%`, `_`) to `.ilike("name", ...)` in `artifacts/api-server/src/routes/admin/brands-management.ts`. Covered by `artifacts/store/src/__tests__/cat-026-brands-error-and-wildcard.test.ts`.
