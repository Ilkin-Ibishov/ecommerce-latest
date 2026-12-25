# Design note: self-hosted Evolution API for WhatsApp

Replaces paid UltraMsg (\$39/store/month) with a self-hosted Evolution API v2 service on Railway so the platform and each store can send WhatsApp messages via in-admin QR pairing at near-zero marginal cost, while keeping a clean path to official Meta Cloud API later.

## 1. Why Evolution API v2

- **Cost:** Runs as one lightweight container inside Railway Hobby's \$5/month credit alongside `satio-prod` (~194 MiB) and sleeping `ecommerce-test` (~0.25 \$/mo).
- **UX:** Store owners scan a QR code directly inside Settings → WhatsApp instead of registering, paying, and copying tokens from UltraMsg.
- **Future-proof:** Evolution API v2 exposes the same REST contract for both `WHATSAPP-BAILEYS` (QR pairing now) and `WHATSAPP-BUSINESS` (official Meta Cloud API once a store or the platform has VÖEN).

## 2. Infrastructure (Railway, light single-container mode)

- **Image:** `atendai/evolution-api:v2.x` (pin an exact release tag at deploy time; never `:latest`).
- **Networking:** Private Railway network only (`http://evolution.railway.internal:8080`). No public domain is exposed; only `api-server` calls it.
- **Persistence:** Attach a Railway Volume at `/evolution/instances` so Baileys auth keys survive container restarts, plus Postgres (`?schema=evolution` on Supabase Postgres, or a separate free Neon Postgres) for instance metadata.
- **Memory & storage minimization:**
  - `CACHE_REDIS_ENABLED=false`, `CACHE_LOCAL_ENABLED=true` (avoids a separate Redis container).
  - `CONFIG_SESSION_PHONE_SYNC_FULL_HISTORY=false`
  - `DATABASE_SAVE_DATA_CHATS=false`, `DATABASE_SAVE_DATA_CONTACTS=false`, `DATABASE_SAVE_DATA_NEW_MESSAGE=false`, `DATABASE_SAVE_DATA_HISTORIC=false`
  - `NODE_OPTIONS=--max-old-space-size=192`
  - Expected footprint: ~180–230 MiB for 1–5 active store numbers (+30–60 MiB per additional concurrent Baileys socket).
- **Secrets:** `AUTHENTICATION_API_KEY` is shared only between the Evolution service and `api-server` (`EVOLUTION_API_KEY`). It is never sent to browsers or stored in client state.

## 3. Database migration (`supabase/migrations/`)

Extend `public.messaging_credentials` (created in `20261207000800_messaging_credentials.sql`) without breaking existing rows:

1. Widen `provider` check constraint: `CHECK (provider IN ('ultramsg', 'evolution'))`.
2. Widen `status` check constraint: `CHECK (status IN ('connecting', 'connected', 'disconnected', 'error'))`.
3. Keep existing RLS (`service_role` only; `anon`/`authenticated` revoked) and `trg_messaging_credentials_guard_store_id`.

For `provider = 'evolution'`:
- `instance_id` is deterministic: `store_<store_id>` (never user-supplied, preventing cross-tenant collisions).
- `token_ciphertext` / `token_iv` / `token_tag` store the encrypted per-instance token returned by Evolution API (AES-256-GCM via existing `MESSAGING_CREDENTIALS_KEY`).
- `sender_phone` stores the linked E.164 phone extracted from `CONNECTION_UPDATE` (`99450…@s.whatsapp.net` → `+99450…`).

## 4. Backend changes (`artifacts/api-server`)

### 4.1 Config (`src/lib/config.ts`, `src/lib/production-config.ts`)
Add optional env vars:
- `EVOLUTION_API_URL` (e.g. `http://evolution.railway.internal:8080`)
- `EVOLUTION_API_KEY` (master key for instance lifecycle & sends)
- `EVOLUTION_PLATFORM_INSTANCE` (e.g. `platform_main`, used for signup OTPs and fallback)
- `EVOLUTION_WEBHOOK_SECRET` (shared secret verified on inbound webhooks)

`production-config.ts` treats messaging as configured when **either** Evolution (`EVOLUTION_API_URL` + `EVOLUTION_API_KEY` + `EVOLUTION_PLATFORM_INSTANCE`) **or** UltraMsg (`ULTRAMSG_INSTANCE` + `ULTRAMSG_TOKEN`) is set.

### 4.2 Evolution client (`src/lib/evolution-client.ts`, new, <200 lines)
Thin `fetch` wrapper (all calls pass `apikey: config.evolutionApiKey` with an explicit timeout):
- `createOrConnectInstance(instanceName, webhookUrl, webhookSecret)`: calls `POST /instance/create` (`integration: "WHATSAPP-BAILEYS"`, `qrcode: true`, webhook subscribed to `CONNECTION_UPDATE`); if the instance already exists, calls `GET /instance/connect/{instance}`. Returns `{ qrBase64, state, token }`.
- `getConnectionState(instanceName)`: `GET /instance/connectionState/{instance}` → `open` | `connecting` | `close`.
- `sendEvolutionText(instanceName, phone, text)`: `POST /message/sendText/{instance}` with `{ number, text, delay: 1200 }` (`number` is digits-only without `+`; `delay` adds natural typing pause to reduce ban risk).
- `logoutAndDeleteInstance(instanceName)`: `DELETE /instance/logout/{instance}` then `DELETE /instance/delete/{instance}` (idempotent on 404).

### 4.3 Credential resolution & sending (`src/lib/messaging-credentials.ts`, `src/lib/whatsapp.ts`)
- `Credentials` gains `provider: "evolution" | "ultramsg"`.
- `resolveCredentials(storeId)` priority:
  1. Store's `evolution` row with `status = 'connected'` (when `EVOLUTION_API_URL` is configured).
  2. Store's `ultramsg` row (backward compatibility during transition).
  3. `platformCredentials()` (Evolution platform instance first, else UltraMsg env fallback).
- `sendWithCredentials` in `src/lib/whatsapp.ts` dispatches on `creds.provider`. All existing callers (`sendWhatsAppOTP`, `sendWhatsAppPasswordChanged`, `sendWhatsAppStaffInvite`, `sendWhatsAppStatusUpdate`, `sendWhatsAppOwnerDeliveryFailed`, `sendWhatsAppTestMessage`) and `recordOtpUsage` stay unchanged.

### 4.4 Admin & webhook routes
- `src/routes/admin/whatsapp-settings.ts` (all owner-only via `requireAdmin`, scoped by `req.storeId!`):
  - `GET /admin/settings/whatsapp` — returns `{ configured, provider, status, sender_phone, instance_id, token_last4, platform_fallback, evolution_enabled }`.
  - `POST /admin/settings/whatsapp/connect` — creates/connects `store_<storeId>`, upserts `messaging_credentials` (`provider: 'evolution'`, `status: 'connecting'`), writes audit (`connect_whatsapp_evolution`), returns `{ status, qr_base64 }`.
  - `DELETE /admin/settings/whatsapp` — if `evolution`, logs out and deletes `store_<storeId>` in Evolution API, removes DB row, writes audit (`remove_whatsapp_credentials`).
  - Existing `PUT /admin/settings/whatsapp`, `POST /admin/settings/whatsapp/test`, and `GET /admin/settings/whatsapp/usage` remain intact.
- `src/routes/webhooks/evolution.ts` (new, mounted in `src/app.ts` at `/api/webhooks/evolution` before `storeContext`, like `/api/sentry-tunnel`):
  - Verifies `x-webhook-secret` header using `crypto.timingSafeEqual` against `EVOLUTION_WEBHOOK_SECRET` (returns `401` on mismatch).
  - Handles `event === "connection.update"`: maps `data.state` (`open` → `connected`, `close` → `disconnected`, `connecting` → `connecting`), extracts `sender_phone` from `sender` JID, updates matching `messaging_credentials` row by `instance_id` (`provider = 'evolution'`).
- Update `lib/api-spec/openapi.yaml` and regenerate hooks/schemas (`pnpm --filter @workspace/api-spec run codegen`).

## 5. Frontend changes (`artifacts/store`)

Update `src/pages/admin/settings/WhatsAppSection.tsx` and all three locale files (`az`, `en`, `ru` under `src/lib/i18n/messages/*/admin/settings.ts`):
- When `evolution_enabled` is true:
  - **Not connected / disconnected:** Show **"WhatsApp-ı qoş"** button. Clicking calls `POST /admin/settings/whatsapp/connect` and displays the returned QR code image (`data:image/png;base64,...`) with 3-second polling on `GET /admin/settings/whatsapp` until `status === "connected"` (stops on unmount or after 90s with a **"QR-ı yenilə"** button).
  - **Connected:** Show linked `sender_phone`, green status badge, **"Test mesajı göndər"**, and **"Ayır"** (using `useConfirm()`).
  - **Disconnected alert:** Show a clear warning banner when a previously connected session drops (`status === "disconnected"`), noting whether the platform fallback is covering messages.
- Existing monthly usage table (`GET /admin/settings/whatsapp/usage`) stays untouched.

## 6. Anti-ban rules & rollout plan

- **Anti-ban guardrails:** Transactional messages only (OTP, order/delivery updates, staff invite); never add bulk marketing broadcasts on Baileys. Keep `delay: 1200` ms and encourage active stores to pair their own business number so traffic is distributed.
- **Phase 1 (Staging):** Deploy Evolution API on `ecommerce-test`, pair a dedicated test number as `platform_main`, verify OTP, shipped message, QR pairing, and disconnect webhook on `test.satio.website`.
- **Phase 2 (Production):** Deploy Evolution API on `satio-prod`, pair the platform production number, keep UltraMsg env vars as a 7-day rollback fallback, then remove UltraMsg.

## 7. Verification plan

- **Unit tests (`pnpm test:unit`):** Evolution client fetch contract, `resolveCredentials` priority & fallback, `sendWithCredentials` dispatch, webhook secret timing-safe check & state transitions, cross-tenant isolation (`store_<req.storeId>` only).
- **DB tests (pgTAP):** Verify `messaging_credentials` accepts `evolution` + new statuses and still rejects unknown providers/statuses and client access.
- **Checks:** `pnpm run typecheck`, `pnpm test:unit`, `pnpm run audit:invariants`, `pnpm run docs:index`, `pnpm run docs:size`.

## 8. Decisions (finalized 2026-12-25)

1. **DB for Evolution API:** Use the existing Supabase Postgres with an isolated `?schema=evolution` schema (`satio-test` for staging, `satio-prod` for production). Avoids adding a separate Neon account/cold-start risk; light mode stores <5 MB and never touches `public`.
2. **UltraMsg removal:** Remove the manual UltraMsg form from `WhatsAppSection.tsx` in this phase so owners only see QR pairing. Keep `ULTRAMSG_*` env fallback in the backend for a 7-day rollback window after prod cutover, then remove UltraMsg completely in a follow-up cleanup PR.
3. **Railway topology:** Two isolated Evolution services — one inside `satio-prod` (24/7, private network `http://evolution.railway.internal:8080`) and one inside `ecommerce-test` (with **App Sleeping** enabled so staging stays ~\$0.20/mo). Keeps prod WhatsApp sessions isolated from test runs and avoids exposing Evolution API to the public internet.
