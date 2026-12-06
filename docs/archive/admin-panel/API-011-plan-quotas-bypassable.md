# API-011: Plan quotas are bypassed by duplicate, never enforced for admins, and fail open

Status: open
Severity: medium
Type: business
Area: Admin API — plan quotas (super-admin platform)
Files: artifacts/api-server/src/routes/admin/products.ts:54, artifacts/api-server/src/routes/admin/products.ts:265, artifacts/api-server/src/routes/admin/users.ts:96, artifacts/api-server/src/routes/admin/users.ts:269, artifacts/api-server/src/routes/admin/usage.ts:25, artifacts/api-server/src/middlewares/enforceQuota.ts:58-62, artifacts/api-server/src/lib/store-hooks/quota-io.ts:141-150

## Problem
The store reports two quota-bounded resources, `products` and `admin_users` (`usage.ts:25`), but enforces
only one, on one route. `POST /admin/products/:id/duplicate` creates a product without
`enforceQuota("products")`. Neither `POST /admin/users` nor `PATCH /admin/users/:id/role` calls
`enforceQuota("admin_users")`, although `countLiveUsage("admin_users")` exists (`quota-io.ts:141-150`).
`enforceQuota` also lets the request through on any unexpected error.

## Evidence
- `products.ts:54` `router.post("/admin/products", requireAdmin, enforceQuota("products"), ...)`.
- `products.ts:265` `router.post("/admin/products/:id/duplicate", requireAdmin, async ...)` — no quota middleware, inserts a product at `:276`.
- `users.ts:96` and `:269` — no quota middleware; both can raise the number of `role = 'admin'` users.
- `grep -rn enforceQuota src` → used only at `products.ts:54`.
- `enforceQuota.ts:58-62`: `catch (err) { logger.warn(...); next(); }`. Also `quota-io.ts:146-149` returns 0 usage when the count
  query fails, which also allows the request.

## Impact
A shop on a limited plan can exceed its product limit by duplicating products, and its admin-user limit
through the users page, so plan limits do not hold. Usage shown on `/admin/usage` can exceed the plan
limit with no block.

## Fix
Add `enforceQuota("products")` to the duplicate route. Add `enforceQuota("admin_users")` to `POST /admin/users`
(when `role === "admin"`) and to `PATCH /admin/users/:id/role` when the new role is `admin`. This needs a
small wrapper that skips when the target role is not admin. Decide fail-open vs fail-closed explicitly in
a design note. At minimum, count-query errors should not read as 0.

## Acceptance
- With a products limit equal to current usage, `POST /admin/products/:id/duplicate` returns 403 (unit test with a mocked limit, like the existing enforceQuota tests).
- With `admin_users` at its limit, promoting a user to `admin` returns 403; promoting to `staff` still works.
