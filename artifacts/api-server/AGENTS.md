# API server (`artifacts/api-server`)

Express 5 · Node 24 · TypeScript · Zod from `@workspace/api-zod` · Supabase with RLS and tenant scoping.

## Express 5
- Name every wildcard: `app.get("/{*splat}", …)`, never `"*"`. Optional params: `/orders{/:id}`.
- Express 5 catches rejected async handlers itself, so do not write `try/catch` only to call `next(err)`.
- Read path params with `param(req, "id")` and check ids with `isUuid()` from `src/lib/param.ts`; never write
  a new UUID regex or `Array.isArray(req.params…)` helper.
- Annotate handlers as `Promise<void>`. Send the response, then `return;` on its own line, never
  `return res.status(…)…`.

## Validation and errors
- Validate every body with `.safeParse()` against an `@workspace/api-zod` schema. Never pass a raw `req.body` on.
  A new or changed route goes into `lib/api-spec/openapi.yaml` first (grep its path, never read the file whole); its zod is generated, never hand-written.
- Check Supabase's `error` on every write and answer a real 4xx or 5xx through the shared `sendDbError` helper.
  Never answer `success: true` after a failed write. For an unexpected failure use `sendInternalError(req, res, ctx, msg)`
  from `lib/db-error`; never put `error.message` in a response.

## Logging and security
- Never use `console.log`. Use `req.log.info({ … }, "msg")` in routes and the `logger` from `./lib/logger` elsewhere.
- Never log tokens, credentials or customer PII. Never hardcode an admin or bypass token.
- Every query respects the tenant boundary and RLS. Inventory and order mutations follow the ledger rules
  (skill `inventory-domain`).

## Structure
- Domain rules shared with the store (order statuses, AZ phone, geo bounds, Baku time, address details) live in
  `@workspace/common`. Import them; do not redefine them in a route.
- A route file near 200 lines splits by concern into a sibling module (`admin/orders-export.ts`,
  `site-settings-upload.ts`, pure checks in `src/lib/`), mounted before the `/:id` routes it could shadow.
- Public read-only storefront GETs call `setPublicStorefrontCache(res)` (`src/lib/public-cache.ts`); nothing
  per-shopper or admin is cached.
