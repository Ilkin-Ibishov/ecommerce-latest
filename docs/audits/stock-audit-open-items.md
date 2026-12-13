# Stock audit 2026-12-13: open items in order

Every gap from the stock audit ("Stok idarəetməsi: tam audit" Claude Doc), by its number there, in fix order.
Rules for Q1–Q16 are in `docs/business-rules.md`.

## Phase 1: PR #297
#3 negative-stock flag per store · #6 adjust endpoint owner-only · #13 no silent hold expiry · #18 posted documents
immutable · #19 idempotency · store checks in stock functions. Found after it and fixed: stock writers callable
only by the server (#302, PR #303); `get_low_stock_signals` filters by store (#301, slice S1).

## v1 phase 1, slices S2–S4: the 9 business gaps (Ilkin 2026-12-13)
1. #1 `unit_cost` frozen on sale lines, cost as movement input, forward-dated only (Q1).
2. #2 Opening cost kept; 0 only by an explicit "pulsuz" tick (Q7, #23).
3. #4 Owner cost correction, "Az gəldi", sanity check on entered cost (Q12).
4. #5 Online order reserves, stock leaves at courier assignment (Q2, Q9, Q13).
5. #6 All stock changes through one RPC; side doors closed; `verify_stock_integrity` (Q4).
6. #7 Courier returns received at the shop; unreturned items owed (Q6).
7. #8 Counter sale void: owner, same day, reason.
8. #9 Seller screens without cost or margin (Q3).
9. #11, #12 Till at 0 capped and refused on reserved units; stocktake timing, "0 sayılacaq" (Q5).

## After the 9 gaps
- Cost: #17 extra costs · #16 receipt cancel restores cost · #21 cost after negative stock · 4-decimal cost.
- Proof (in S4 since 2026-12-13): Postgres concurrency tests, lock order, integrity check in CI.
- Flows: #14 reserved-unit warning · #15 hold pick-up as a sale · line discount split · four payment methods ·
  margin from sale documents · per-store numbering.
- Roles: owner, seller, courier in the database; append-only audit log.
- Features: returns and exchanges (Q10) · boxes (#10) · offline till (#20, Q8; after v1) · variant swap (#22) · loss report
  (#24) · labels (Q15).
- Design (canvas, parallel): #25–#30, remove Menecer and Anbardar (Q16), one "bitir" (Q14).

## Open
None. The follow-up questions (printer, opening cost, write-off reasons, faulty vs damaged, box returns and
perishable parts, open batches in a count, whole units) were settled on 2026-12-13; see `docs/decisions.md`.
