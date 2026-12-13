# Stock audit 2026-12-13: open items in order

Every gap from the stock audit, in the order to fix it, with where its rule lives. Full audit (Azerbaijani):
"Stok idarəetməsi: tam audit" Claude Doc. Numbers are the audit's. Rules for Q1–Q16 are in `docs/business-rules.md`.

## Phase 1, done in PR #297 (safety, no rule change)
#3 negative-stock flag per store · #6 stock adjust endpoint owner-only (the other side doors stay in slice 1) ·
#13 holds no longer expire silently · #18 posted documents immutable · #19 order and adjust idempotency ·
store checks in SECURITY DEFINER stock functions. Found while fixing, not yet fixed: `get_low_stock_signals` reads
the low-stock threshold with no store filter; `set_product_stock_safe` is executable by anon and authenticated.

## v1 first slice: the 9 business gaps (Ilkin 2026-12-13; sliced by the v1 development plan)
1. #1 Cost frozen on every sale line (`unit_cost`), movements carry cost as input, forward-dated only (Q1).
2. #2 Opening cost kept from product creation; 0 means free only by an explicit tick (Q7, #23).
3. #4 Owner-only cost correction, "Az gəldi", sanity check on entered cost (Q12).
4. #5 Online order reserves at placement, leaves stock at courier assignment (Q2, Q9, Q13).
5. #6 Every stock change through one RPC; product page, M7, order edit, courier write-off and Excel re-import
   stop changing stock directly; `verify_stock_integrity` runs (Q4).
6. #7 Courier returns are received at the shop; unreturned items owed at line price (Q6).
7. #8 Counter sale void: owner only, same day, with a reason.
8. #9 Seller screens without cost or margin; cost write-only (Q3).
9. #11 and #12 Till at 0 limited to the basket quantity and refused on reserved units; stocktake `counted_at`
   per line, snapshot refreshed, zones summed, "0 sayılacaq" list (Q5).

## After the first slice (architect's order)
- Cost accuracy: #17 extra costs spread by value · #16 receipt cancel restores cost and respects reservations ·
  #21 cost rule when stock comes back from negative · cost precision 4 decimals · packaging cost counted once.
- Proof under load: Postgres concurrency tests, lock order, `verify_stock_integrity` in CI.
- Flows: #14 till warns on reserved units · #15 hold pick-up as a counter sale with the deposit · discount split per
  line · payment methods to the four decided · margin report from sale documents · per-store numbering and barcodes.
- Roles and audit: owner, seller, courier in the database; append-only audit log with device and screen.
- New features: returns and exchanges (Q10) · bundles to the box model (#10) · offline till (#20, Q8) · variant
  swap (#22) · loss and theft report (#24) · labels (Q15).
- Design, in parallel on the canvas: #25 history filters · #26 phone stocktake · #27 touch targets ·
  #28 dead links · #29 batch box prep · #30 owner tasks on the phone · remove Menecer and Anbardar (Q16) ·
  one "bitir" meaning (Q14) · jargon and 360px text.

## Still open
- Q15: which label printer, if any (Ilkin).
- Write-off reasons for personal use and decor; "faulty" vs "damaged" on returns; recipe change and perishable
  parts for boxes; open box batches during a count; whether v1 sells whole pieces only (the audit proposes yes).
