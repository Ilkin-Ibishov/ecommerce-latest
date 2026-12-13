# S2 roles: builder notes

Spec `docs/archive/tasks/s2-roles.md`, design note `docs/archive/design-notes/s2-roles.md`, QA plan `docs/archive/audits/s2-roles-qa.md`.

## Gaps
None open. Every business question met in the build already had a ruling:
- Staff seat limits for sellers and couriers: S15 (spec, out of scope).
- A seller typing a receipt cost (write-only cost): S3; today the API drops a seller's cost without an error.
- Seller catalog edit, orders, courier deliveries: S12, S9, S10.

## Blocked
- Nothing blocks the slice. G1 and G4 owner sign-off were delegated by the owner on 2026-12-13.

## Assumptions
- Stored role names stay `admin` (owner) and `staff` (seller); the UI says owner, seller and courier.
- The owner role is never given through `POST /admin/users` or `PATCH /admin/users/:id/role` (both answer 400);
  a store's first owner comes from provisioning, which `set_user_role` still accepts.
- The `admin_users` quota check left the users route: it only counted owners, and no route makes an owner now.
  `api-011-quota-enforcement.test.ts` now expects 400 for `role: "admin"` instead of the quota 403.

## Not verified
- AC9 and AC10 (staff screen choices, courier badge, courier screen) have no screenshot; checked by code review.
- No local database or `pnpm install` in this build: pgTAP, integration tests, typecheck and codegen drift are
  proven by CI only. Generated `api-zod` and `api-client-react` files were edited by hand to match orval output.

## Findings for later (not this slice)
- `ensure_an_admin_remains` counts admins across all stores, not per store.
- The route-guard table shows routes that are stricter than the rules allow (seller receipt confirm, catalog
  edit, orders); they open in S3, S12 and S9.
