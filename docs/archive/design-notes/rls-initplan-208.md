# RLS initplan for store policies (#208)

**Problem.** The stock RPCs (and Margin, Warehouse) time out on ~7.5k products. Cause: every `store_isolation` and
`store_api_scope` policy is `store_id = current_store_id()`. For a STABLE function in a policy Postgres re-evaluates it
for each row, and `current_store_id()` parses the request headers/JWT JSON each time. The RPCs scan `stock_movements`
three times and join several tenant tables, so the call runs hundreds of thousands of times. It is not a pagination
problem: the data volume is small, and the RPCs already return only what the dashboard counts.

**Evidence** (test DB, rolled-back experiment with the same policy change): `get_dead_stock_signals` 3.1 s to 0.07 s,
`get_reorder_suggestions` 1.7 s to 0.09 s. `get_low_stock_signals` was 0.5 s.

**Change.** One migration rewrites all 106 policies (53 tables x 2) to `store_id = (select public.current_store_id())`,
which Postgres runs once per statement. Same roles, commands and predicate. It raises if a policy has any other shape.
`add_store_isolation()` is updated so new tables get the same form.

**Trade-off.** Value is fixed for the statement: fine, because the store comes from the request JWT/header, not a row.
Runs on an empty database and on one with rows (policy DDL only, no data touched).

**Not verified / risk.** Isolation behaviour is covered by the existing pgTAP isolation tests; local pgTAP/`db:rebuild`
need Docker and were not run here. `schema.snapshot.txt` needs the regenerated policy lines (CI schema-replay shows them).
