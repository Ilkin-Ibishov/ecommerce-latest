# CNT-002: First-admin setup page can never succeed: it does not send the bootstrap secret

Status: open
Severity: high
Type: bug
Area: Admin setup (`/admin/setup`)
Files: artifacts/store/src/pages/admin/AdminSetupPage.tsx:22, artifacts/store/src/pages/admin/AdminSetupPage.tsx:25, artifacts/store/src/pages/admin/AdminSetupPage.tsx:31, artifacts/api-server/src/routes/bootstrap.ts:15-31, artifacts/store/src/pages/admin/AdminLayout.tsx:155-171

## Problem
`POST /bootstrap/admin` always requires `body.secret` to equal `BOOTSTRAP_SECRET`, and it fails
closed when the variable is unset. The setup page has no secret field and posts only
`{ phone, name }`, so every attempt gets 403 `Forbidden`. The page then shows that raw English string
as the error.

## Evidence
```ts
// AdminSetupPage.tsx:25
body: JSON.stringify({ phone: phone.trim(), name: name.trim() }),
// bootstrap.ts:16-31
const bootstrapSecret = process.env.BOOTSTRAP_SECRET;
if (!bootstrapSecret) { res.status(403).json({ error: "Forbidden" }); return; }
... Buffer.from(secret ?? "", "utf8") ... timingSafeEqual ... -> 403
```
`AdminLayout.tsx:155-171` links signed-out visitors to `/admin/setup` whenever
`/bootstrap/status` says no admin exists, which sends people into this dead end.
The route comment at `bootstrap.ts:10` ("In production, also requires…") no longer matches the
code, which requires the secret in every environment.

## Impact
A new shop owner cannot create the first admin from the UI. The only way is a manual API call with
the secret, and nothing in the product explains that.

## Fix
Pick one, and record the choice in a design note:
(a) add a secret input to `AdminSetupPage` and send it as `secret`, and translate the server error
codes; or (b) if bootstrapping moves to provisioning (`docs/tasks/store-provisioning.md` says
`BOOTSTRAP_SECRET` is never set on a provisioned store), remove the `/admin/setup` link and page.
Either way, fix the stale comment at `bootstrap.ts:10`.

## Acceptance
- With `BOOTSTRAP_SECRET` set and no admin present, the setup page creates the first admin end to end.
- Errors shown on the page come from `t()`, not raw server strings like `Forbidden` / `invalid_phone`.
