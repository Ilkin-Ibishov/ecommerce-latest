# Audit log: lines that cannot be lost (#656)

Status: part 1 shipped; part 2 option B built 2026-12-24 (owner's delegation): `run_audited` in
`20261224130000_run_audited.sql`, used by `runCashRpc`, goods receipts, stocktakes and the till's void, withdraw and
approve. Route-only writes (product price, deletes, settings) still use part 1.

## Problem
`writeAudit` inserts after the action has committed and does not wait. If that insert fails, the action stands and
the line is missing. For money, stock, role and delete actions the owner must be able to trust "not in the log, so
it did not happen".

## Part 1 (this PR)
- `actor_name` saved on every line (trigger), so a removed person's lines keep their name.
- A failed insert is retried once, then reported to Sentry with the action name. Still not atomic.

## Part 2 options (atomic)
| | How | Covers | Cost |
|---|---|---|---|
| A. Audit inside each database function | Each money/stock function writes its own line (as the role and delivery-fee functions already do) | Exactly the actions changed | ~30 functions, one batch of migrations per area |
| B. `run_audited(fn, params, audit)` | One SQL function calls an allow-listed RPC and inserts the line in the same transaction; `runCashRpc` and the other RPC callers switch to it | Every RPC-based action at once (cash, bank, expenses, debts, receipts, stocktakes, reservations, returns, voids) | One migration + an allow-list; dynamic call needs a strict list and a test per entry |
| C. Table triggers + `x-actor-id` header | The API sends the actor like `x-store-id`; triggers on the ledgers write the line | Every write path, also future ones | Lines built from rows, less readable; touches every ledger table |

Route-only writes that are not one RPC (product price, product/supplier delete, settings) get small functions or
stay on part 1.

**Recommendation: B**, then A for the few route-only actions. B makes ~40 money and stock actions atomic with one
migration and keeps today's readable details. The till and cash code is also being changed by the Pul module work,
so B starts after that lands.

## Retention (decided 2026-12-24, docs/decisions.md)
12 months for every plan; Pro keeps 3 years and can export CSV. The purge job and the export are #662.
