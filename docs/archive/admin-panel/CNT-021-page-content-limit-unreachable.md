# CNT-021: Page content "500 KB" limit is unreachable: the JSON body limit is 100 KB

Status: open
Severity: low
Type: defect
Area: Pages API
Files: artifacts/api-server/src/routes/pages.ts:492-496, artifacts/api-server/src/app.ts:72-73

## Problem
The translation PUT validates content up to 500 KB with a friendly error. But `express.json` is
capped at 100 KB for the whole app, so any body above ~100 KB is rejected by the body parser with 413
before the route runs. The owner gets a generic failure instead of the documented limit and message.

## Evidence
```ts
// pages.ts:492-496
// Validate content size (max 500 KB)
if (... Buffer.byteLength(content, "utf-8") > 500 * 1024) { res.status(400).json({ error: "Content must not exceed 500 KB" }); ... }
// app.ts:72-73
// SEC-012: Explicit JSON body size limit
app.use(express.json({ limit: "100kb" }));
```

## Impact
Long pages (full terms and conditions in three languages) fail to save with an unclear error.

## Fix
Pick one limit. Either lower the route check to what the parser allows and show it in the editor, or
mount a route-specific `express.json({ limit: "512kb" })` for `PUT /admin/pages/:id/translations/:locale`
(SEC-012 stays in force for the rest of the app).

## Acceptance
- Saving 150 KB of content either succeeds or fails with the route's own translated size message, never a bare 413.
