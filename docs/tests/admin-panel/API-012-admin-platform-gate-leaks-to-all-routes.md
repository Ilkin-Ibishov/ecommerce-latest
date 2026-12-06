# API-012: The admin router's platform-status gate runs for every later /api route

Status: fixed
Severity: medium
Type: defect
Area: Admin API — router mounting / platform suspension
Files: artifacts/api-server/src/routes/admin/index.ts:31-36, artifacts/api-server/src/routes/index.ts:33-49, artifacts/api-server/src/lib/store-hooks/platform-status.ts:76-101

## Problem
The admin router is mounted without a path prefix (`router.use(adminRouter)`). Its first middleware is a
`router.use(...)` with no path that applies `platformStatus("admin_read" | "admin_write")` to every request
that enters it. Express runs that middleware for every `/api` request that has not been answered yet,
not only `/admin/*`. So when the store is `suspended`, every non-GET storefront request mounted after
the admin router gets the admin-write 403, and storefront GETs are classified as `admin_read`.

## Evidence
- `routes/admin/index.ts:31-36`: `router.use((req, res, next) => { const isRead = ...; platformStatus(isRead ? "admin_read" : "admin_write")(req, res, next); });`
- `routes/index.ts:33` `router.use(adminRouter);` is followed by `inventoryRouter`, `wishlistRouter`, `commentsRouter`,
  `cartRouter`, `bootstrapRouter`, `productsRouter`, `searchRouter`, ... and `platformRouter` (`:34-49`).
- `platform-status.ts:82-87`: `admin_write` while `suspended` → 403 "Store is suspended, write operations are blocked".
  The component doc (`middlewares/platformStatus.ts:16-18`) says that suspension blocks admin writes and orders
  only, and returns 503 for storefront reads. So customer cart, wishlist and comment writes are blocked with
  a 403 about admin writes, and `POST /products/prices` (`routes/products.ts:8`, meant to be `storefront_read`)
  gets that 403 before its own gate. When `disabled`, the gate also denies `/api/platform/*`
  routes served by the same process.
- Overlaps with: SHL-004.

## Impact
Customers of a suspended shop get a confusing "write operations are blocked" error on cart and wishlist
actions instead of the intended maintenance response, and behaviour depends on router order, not on
policy. Any new router mounted after `adminRouter` silently inherits the admin gate.

## Fix
Mount the admin router under its prefix: `router.use("/admin", adminRouter)` with the admin route paths
made relative, or keep the paths and scope the gate: `router.use("/admin", gateMiddleware)` in
`routes/admin/index.ts`. Then add explicit `platformStatus("storefront_read")` / an agreed kind to the
storefront write routes that should be blocked.

## Acceptance
- With status `suspended`, `POST /api/cart/merge` and `POST /api/wishlist` are not answered by the admin gate (unit test with a stubbed status).
- With status `suspended`, `PATCH /api/admin/products/:id` still returns 403 and `GET /api/admin/usage` still returns 200.

## Resolution
- Scoped the admin platform-status middleware in `artifacts/api-server/src/routes/admin/index.ts` to `/admin` (`router.use("/admin", ...)`) so routers mounted after `adminRouter` in `routes/index.ts` never inherit the `admin_read` / `admin_write` gate.
- Storefront write routes themselves are outside SHL file ownership and left untouched here.
- Commit: `f6cbc78`
- Tests: `artifacts/api-server/tests/admin-platform-gate-scope.test.ts` (4 tests covering `POST /api/cart/merge`, `POST /api/wishlist`, `PATCH /api/admin/products/:id`, and `GET /api/admin/usage` under `suspended`).
