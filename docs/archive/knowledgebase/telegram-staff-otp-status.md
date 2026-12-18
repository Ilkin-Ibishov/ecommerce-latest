# Telegram staff OTP: not built (checked 2026-12-08, #233 part 1)

`docs/archive/tasks/telegram-staff-otp.md` is still a deferred spec. No Telegram sending code exists, so there is
nothing to make per-store yet.

## What was checked
- `grep -i telegram` over `artifacts/api-server/src`, `lib/` and `.github`: no hits. No `TELEGRAM_GATEWAY_TOKEN`
  or `STAFF_OTP_CHANNEL` reference anywhere in code.
- `artifacts/api-server/src/lib/messaging-credentials.ts` holds WhatsApp (UltraMsg) credentials only
  (`instanceId`, `token`, `source: "store" | "platform"`).
- The only "telegram" strings in code are a contact-link field in store settings (`artifacts/store/src/lib/settings`,
  `IdentityContactTab.tsx`, `validate-settings.ts`, a seed row in `supabase/migrations/20261201100000_restore_default_rows.sql`).
  It is a storefront link, not an OTP channel.

## Consequence for the spec
Spec §4 says the Gateway token is the platform's, one per deployment. Shared multi-tenancy (§6 of
`shared-multi-tenancy.md`) now puts all stores in one database, so a build must decide per-store versus platform
token and reuse the `messaging-credentials.ts` pattern (encrypted per-store row, `storeDb(req)`, RLS) before
coding. That belongs in the design note when the phase starts.
