# Design note — Per-store sign-in and WhatsApp (shared multi-tenancy T2 §2.3–2.5, T4 §4.3)

Spec: `docs/archive/tasks/shared-multi-tenancy.md` (§4.1, §6), `docs/tasks/store-whatsapp-sender.md`. Gap list: items 2.3, 2.4, 2.5, 3.3 (admin part), 4.3.
Every name below was read in the file cited. Scope: auth, OTP and messaging files only. Routes and RLS belong to other threads.

## 1. What exists today (read)
- `routes/auth.ts`: `/auth/otp/request|verify` take only `phone`. Lookup is `users.phone`; Auth user is created with `phone`; session email is `<digits>@phoneauth.internal`; recovery is `listUsers` matched on phone.
- `lib/otp.ts`: production uses table `otp_requests` (store_id column exists since `130100`, default = first store); the `Map` is dev-only (`IS_DEV`), keyed by phone. Rate limit queries by phone only.
- `lib/whatsapp.ts`: module-level `ULTRAMSG_INSTANCE/TOKEN`, `VITE_STORE_NAME` and `ADMIN_PHONE` fallbacks ("ILK Electronics", a personal number). Callers: `lib/notifications.ts`, `routes/admin/whatsapp.ts`, `routes/auth.ts`.
- `middlewares/requireAdmin.ts`: checks `users.role` only.
- DB: `users UNIQUE(store_id, phone)` (`130200`). `handle_new_user` (remote_schema:1786) inserts `public.users` with **no store_id**, so a row created for store B lands in the first store.

## 2. Design
**A. Store of a request (new `lib/request-store.ts`).** Resolves the store from the request `Origin` host (fallback `Host`) through `store_domains` (verified, store `active`), same query as `routes/store-by-host.ts`. Used only by the unauthenticated OTP routes, so it selects what code is sent and which account is opened, never data. Unknown host: 404 `store_not_found`. Dev/test: `X-Store-Slug` header or the first store, outside production only.

**B. Identity (`routes/auth.ts`, migration 1).**
- Lookup `users` by `(store_id, phone)`.
- Auth user is created **without `phone`**, with `app_metadata: { store_id }` and email `<digits>.<store_id>@phoneauth.internal`. Phone is project-unique in Auth, so this is what lets one number exist in two stores.
- `listUsers` recovery matches the new email.
- Migration 1 (`handle_new_user`): reads `store_id` from `raw_app_meta_data` only (never user metadata), keeps `search_path` pinned. **Transitional:** with no store in metadata it falls back to the column default, because other `createUser` callers (admin staff creation, bootstrap, platform auth) belong to other threads. The refusal required by spec §4.1 ships once they pass `store_id`; tracked in the PR text.
- Existing first-store users: public row found by `(store_id, phone)`, then `updateUserById` rewrites the email to the new form on next sign-in. Nobody is locked out and no backfill is needed.

**C. OTP (`lib/otp.ts`, migration 1).** All functions take `storeId`. Rows insert and query `(store_id, phone)`. The dev Map key becomes `storeId:phone`. A per-phone cap across stores (10/hour) limits flooding. Production already stores OTPs in Postgres, so it works across instances; the Map stays dev-only. Index `otp_requests(store_id, phone, created_at)`. Test phones still bypass only outside production.

**D. Per-store WhatsApp (`lib/whatsapp.ts`, new `lib/messaging-credentials.ts`, migration 2).**
- Table `messaging_credentials`, key `(store_id, provider)`, columns as in `store-whatsapp-sender.md` §4 plus `store_id`; RLS on, no client policies, `REVOKE ALL` from anon/authenticated. Token encrypted with AES-256-GCM, key env `MESSAGING_CREDENTIALS_KEY`, read and decrypted on each send, never returned or logged.
- Resolution when sending: store row, else platform `ULTRAMSG_*` env, else none. **Trade-off:** platform fallback keeps the first store working, but a code sent through the shared number is readable by whoever owns it; the message therefore always names the store. A later release can drop the fallback.
- Store name and contact phone come from that store's `site_settings` (`store_name`, `contact.phone`); the "ILK Electronics" and `ADMIN_PHONE` fallbacks are removed.
- Every send function takes `storeId`. `notifications.ts` already has the order; it passes `orders.store_id`.
- Admin routes `GET/PUT/DELETE /admin/settings/whatsapp` + `POST .../test` (to the caller's own phone), `requireAdmin`. The existing `/admin/whatsapp/status|test` are re-pointed at the caller's store. Validate with UltraMsg before saving (instance status endpoint, checked in docs when implementing).
- Test sends never reach real customers: tests mock `fetch`; the test site has no credentials, so the mock-log path applies.

**E. Admin session bound to a store (`requireAdmin.ts`).** Also select `users.store_id`; set `req.storeId` from the user's own row (spec: the signed-in user's store wins). If the host resolves to a store and it differs from the user's, 403. The second old `requireAdmin` in `lib/supabase.ts` gets the same.

## 3. Slices (each a small PR, merged when CI is green)
1. Identity + OTP + `requireAdmin` + migration 1 (A, B, C, E).
2. Per-store WhatsApp (D) + migration 2.
3. Optional: admin settings screen for WhatsApp (UI), only if wanted.
Unit tests per slice (store A/B same phone, cross-store OTP rejection, rate limit, resolution order, token never in responses). Integration tests run in CI only.

## 4. Suggested change vs. the spec
Spec §4 puts credentials per database. Here they are per `(store_id, provider)` because the database is now shared.

## Blocked / Assumptions / Not verified
- Blocked: none.
- Assumptions: Origin host identifies the store for sign-in; the owner approved §4.1 (decisions 2026-11-30); migrations are applied by the owner in the SQL Editor.
- Not verified: hosted GoTrue accepts `app_metadata` on `createUser` and users without phone (checked on a local/test DB in slice 1); whether other callers of `createUser` exist beyond those listed by grep; UltraMsg status endpoint name.
