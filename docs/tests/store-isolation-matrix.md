# Store isolation matrix (#169)

Two real stores, A (first store) and B. "Test" names the file that fails if the row breaks. DB tests run in CI (pgTAP); API tests run in CI (`api-integration`).

| # | Attack | Expected | Test |
|---|---|---|---|
| 1 | Anon, B's `x-store-id`, on A's host | Host decides, header ignored by the API | `store-isolation-cross-ids` (x-store-id) |
| 2 | Anon + B header straight to the DB: public tables | Only B's public rows | `store_isolation_policies.test.sql` |
| 3 | Anon + B header: private tables (notifications, coupons) | Nothing | `store_isolation_private_tables.test.sql` |
| 4 | Admin A on host B | 403 | `store-isolation-matrix` |
| 5 | Admin A with B's ids: coupons, banners, products, categories (PATCH/DELETE) | 4xx and row unchanged in DB | `store-isolation-cross-ids` |
| 6 | Admin A with B's order id: status, notes | 4xx, order unchanged | `store-isolation-cross-ids` |
| 7 | Admin A lists (coupons, products, banners, orders export, users) | No B rows | `store-isolation-cross-ids` |
| 8 | Admin A writes into B at the DB | 42501 or silent no-op | `store_isolation_policies`, `..._private_tables` |
| 9 | `store_api` role reading or inserting across stores | Hidden / denied | `store_isolation_policies` |
| 10 | OTP issued for A used on B | 4xx | `store-isolation-cross-ids`, `per-store-otp.test.ts` |
| 11 | Customer token of A on B (profile, orders); B order id by A | 4xx | `store-isolation-cross-ids` |
| 12 | Store admin token on platform routes | 401/403/404 | `store-isolation-cross-ids` |
| 13 | Unknown or unverified host | 404 | `store-isolation-matrix` |
| 14 | A tenant table without the restrictive policy | CI fails | `tenant_isolation_catalog.test.sql` |

## Audit items

- **B3 `is_admin()` still global.** Still present (19 policy lines in the snapshot) on purpose. Safe because every client-reachable tenant table has the restrictive `store_isolation` policy, which is ANDed with `is_admin()`. Row 14 fails CI if one is missing. Rows 5 and 8 prove an admin of A cannot reach B.
- **B4 anon header.** `x-store-id` selects the store for anon DB reads. Row 3 proves private tables stay empty; row 14 guards new tables. The API ignores the header (row 1).
- **S4 `getAdminSupabase` in routes.** Remaining uses: `auth.ts`, `public-signup`, `store-by-host`, `seo`, `store-metrics`, `platform/store-domains`, `platform/store-export`. They resolve the store from the host or are platform-level (no tenant data without a store id). Not a cross-store hole found; moving them behind `storeDb` stays tracked by the baseline invariant.
- **F3 localStorage keys.** `cart_items`, `cart_session_id`, `site_settings`, `ilk_promo`, `ilk_recently_viewed` and the Supabase auth token are not keyed by store. localStorage is per origin and each store has its own origin (subdomain or custom domain), so nothing leaks today. It would leak if two stores ever shared an origin (path-based multi-store). Low priority; do not add path-based stores without keying these.
