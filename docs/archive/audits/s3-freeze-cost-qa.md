# S3 freeze cost: QA plan

Spec: `docs/archive/tasks/s3-freeze-cost.md`. Design note: `docs/archive/design-notes/s3-freeze-cost.md`.

| AC | Proof | Where |
|---|---|---|
| 1 cost required (ST060), 0 needs the tick (ST061), service 0 allowed, import row without cost refused | pgTAP; integration (variant and product create, nothing saved on refusal); unit (import errors) | `supabase/tests/s3_freeze_cost.test.sql`; `api-server/tests/s3-freeze-cost.integration.test.ts`; `api-server/tests/unit/product-import.test.ts` |
| 2 counter and order lines keep the average (4 decimals); a service line keeps its cost | pgTAP | `s3_freeze_cost.test.sql` |
| 3 later receipt, correction and cancel leave a kept cost alone; an update is refused (ST062) | pgTAP | same |
| 4 one cost row per movement, never rewritten; update and delete refused | pgTAP | same |
| 5 a receipt dated in the past posts at now | pgTAP | same |
| 6 no direct writes to the cost tables by `store_api`, owner or seller; integrity check clean | pgTAP (grants and `request.jwt.claims`); CI `db:rebuild --check` runs `verify_stock_integrity` | same |
| 7 owner correction with note, forward only; seller 403; unchanged save writes nothing | pgTAP; integration | same; `s3-freeze-cost.integration.test.ts` |
| 8 cancel restores the average; short cancel is ST008 with every short item and changes nothing; seller cannot cancel | pgTAP; integration (409 and status stays posted; seller 403) | same; same |
| 9 extra costs spread by value; cost rows add up to invoice + extras | pgTAP | `s3_freeze_cost.test.sql` |
| 10 short units keep the old average; the receipt restarts it | pgTAP | same |
| 11 seller's invoice cost saved, never answered back; seller posts; seller reads no kept sale cost | integration; pgTAP (seller token reads 0 sale cost rows, owner reads them) | `s3-freeze-cost.integration.test.ts`; `s3_freeze_cost.test.sql` |

Negative controls: the owner's token does read kept sale costs (the seller check is not passing on an empty table);
`rebuild_on_hand` still runs after the replay was taken out of it; the route-guard table lists receipt post as
seller and receipt cancel as owner (`api-server/tests/route-guard-table.ts`).

Audit findings 1–6 and 8 (`s3-freeze-cost-notes.md`) each have a pgTAP case in `s3_freeze_cost.test.sql`.

Local run before the PR (2026-12-13): pgTAP 50 files, 579 tests; API integration 1431 passed, 5 skipped (the
allowed skips); serial run 25 passed; store unit 1257 passed; typecheck and `audit:invariants` clean.
