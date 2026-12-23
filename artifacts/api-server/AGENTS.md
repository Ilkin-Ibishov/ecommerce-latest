# API server (`artifacts/api-server`)

Express 5 · Node 24 · TypeScript · Zod from `@workspace/api-zod` · Supabase with RLS and tenant scoping.

## Express 5
- Name every wildcard: `app.get("/{*splat}", …)`, never `"*"`. Optional params: `/orders{/:id}`.
- Express 5 catches rejected async handlers itself, so do not write `try/catch` only to call `next(err)`.
- `req.params.id` can be `string | string[]`. Normalise it:
  `const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;`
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
