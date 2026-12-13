# S12a catalog backend: QA plan

Spec: `docs/archive/tasks/s12-catalog-backend.md`.

| AC | Proof | Where |
|---|---|---|
| 1 new category last | pgTAP | `supabase/tests/s12_catalog_reviews.test.sql` |
| 2 reorder all siblings once, other store refused | pgTAP | same |
| 3 hidden category off the storefront | pgTAP (anon, customer, staff); integration (API 404, list) | same; `api-server/tests/s12-catalog-reviews.integration.test.ts` |
| 4 main page lists subcategory products, chips, `sub` | integration | `s12-catalog-reviews.integration.test.ts` |
| 5 old link 301, live link wins | pgTAP; integration | both |
| 6 delete moves products, promotes, coupons, counts | pgTAP; unit (409, 404, 400) | pgTAP; `store/src/__tests__/cat-categories-api.test.ts` |
| 7 review only after delivered order, one per product | pgTAP `customer_can_review`; integration | both |
| 8 never edited, starts held | pgTAP | `s12_catalog_reviews.test.sql` |
| 9 moderation lists and inbox count | code review of `routes/admin/comments.ts`, `lib/inbox-queries.ts` | not covered by a test |
| 10 no direct client insert | pgTAP; `sec002-sec003-sec004-preservation.test.ts` [3.4] | both |

Guards: `admin-route-guards.test.ts` (table rows for every new and changed route), `admin-routes.test.ts`.
Negative controls: staff still read hidden categories; a not-delivered order does not count; a variant line does.
