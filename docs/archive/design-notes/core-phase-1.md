# Core refactor phase 1: dead code and shared pure utilities

Remove code nothing calls and give duplicated pure helpers one source, with zero behaviour change.

Owner approved the plan on 2026-12-18. Branch `refactor/core-phase-1`.

## Findings on main (77465d12)

- `lib/db` is already deleted. Left over: `drizzle-orm` in the `pnpm-workspace.yaml` catalog, the
  `@esbuild-kit/esm-loader` override that existed only for `drizzle-kit`, and a stale sentence in `replit.md`.
- `requireAdmin` in `artifacts/api-server/src/lib/supabase.ts` has no caller. Four unit tests still list a
  `requireAdmin` key in their `vi.mock("../../src/lib/supabase")` factory; nothing reads it.
- `escapeIlike` / `quotePostgrestValue` are byte-identical in `api-server/src/lib/pagination.ts` and
  `store/src/lib/queries/postgrest.ts`.
- `isSafeBannerUrl`: the API copy takes `unknown` (null/undefined → true, non-string → false); for strings both
  copies agree. The API copy becomes the shared one.
- Coupon expiry: the two functions share only "`YYYY-MM-DD` → end of day Asia/Baku". For other input the API
  passes the trimmed string through; `CouponsPage` calls `new Date(x).toISOString()`, which throws on an invalid
  date. Only the shared part moves; both wrappers keep their behaviour. The throw is flagged in the PR, not fixed.
- The default store UUID is defined in `request-store.ts`, `purge-store.ts`, `store-scope.ts` (`FIRST_STORE_ID`)
  and `store/src/lib/store-context.ts`. Migrations (SQL) and tests keep their literal.
- The nested `I18nProvider` on `/platform` is load-bearing: the outer `az` provider renders the login screen in
  Azerbaijani, the inner `en` one renders the dashboard in English.

## Design

- New package `lib/common` (`@workspace/common`), a copy of `lib/order-pricing`'s setup: TypeScript source
  exported directly, composite tsconfig, referenced from the root and from both apps. No dependencies.
- Old export sites re-export from it (`pagination.ts`, `request-store.ts`, `purge-store.ts`, `store-context.ts`;
  `FIRST_STORE_ID` stays as an alias), so their callers do not change.
- `App.tsx`: drop the outer provider; `PlatformAuthGuard` wraps its login branch in `I18nProvider locale="az"
  includeAdmin`. Visible text is unchanged. `<html lang>` now returns to `az` when the login screen shows again
  after sign-out (it stayed `en` before); the owner approved this.

## Out of scope

The `Authorization: Bearer undefined` question in `userFetch`/`apiRequest`, and the coupon invalid-date throw.
