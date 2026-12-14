# Slice S11 returns: builder notes

Spec `docs/archive/tasks/s11-returns.md`, design note `docs/archive/design-notes/s11-returns.md`. Decisions:
`docs/decisions.md` (2026-12-14, S11). Rules: §5 (returns line marked built), §6 (cash refunds leave the box).

## Built
- Database: `customer_returns`, `customer_return_lines`, `customer_return_refunds` (append-only, written only by
  SECURITY DEFINER functions), debt entry kind `return`, one plan function that both the preview and the create call,
  approve and reject for the owner, a source lookup by receipt number or order id, `cash_box_totals` key
  `return_refund_cash` (S7's single list of cash kinds), `void_counter_sale` refuses a sale with a return (ST169),
  loss report reason `faulty`. Error codes ST160–ST169; migrations `20261216110000`–`20261216110600`.
- API `routes/admin/returns.ts`: source, preview, create (Idempotency-Key required), list, detail, approve, reject.
- Screens: returns list (waiting first), new return, return page with approve and reject; Return links on the till
  receipt, the sales list and the order page; "return" debt entries in the customer's debt list.
- Tests: pgTAP `supabase/tests/s11_returns.test.sql` (101), API `tests/s11-returns.integration.test.ts` (5),
  store `s11-returns-ui.test.ts` (8). Full `pnpm db:rebuild` green (83 pgTAP files, 1646 tests; API run green).

## Assumptions
- A refund is dated at posting: the owner's return at once, a seller's at the owner's approval. Nothing moves while
  a return waits; its units still count as taken, so a second return cannot claim them.
- Till refund order: debt leg first (never below what the customer still owes), then card, card to card and cash,
  each capped at what that leg paid less earlier refunds; what is left (debt already repaid) goes back in cash.
- An order's coupon discount is spread over its non-box lines, the same way checkout applies it today.
- An order return refunds by one method picked on the screen (cash at the shop or card to card).

## Audit
- Own review plus the full database and API run. Found and fixed on this branch: the six S11 RPCs were not listed
  as store-aware, so every S11 route answered 500 through Express (now listed in `store-rpc.ts`, and the sale and
  order lookups in the plan also filter by `default_store_id()`); the seven S11 routes were missing from the route
  guard table (now listed: five for sellers, approve and reject for the owner); cash refunds did not leave the till
  box (now `return_refund_cash` in `cash_box_totals`, with a test).
- Not verified: the screens in a real browser (the workspace cannot download one); covered by component tests and
  typecheck. Two returns of the same sale at the same moment rely on the sale's row lock; pgTAP does not race them.

## Open items
- #349 exchange without the owner's approval (rules §5, Ilkin 2026-12-13): not built; in v1 an exchange is a return
  and a new sale, so a seller's exchange waits for the owner.
- #350 returning single parts of an opened gift box.
- #351 refund through the courier.
- #352 personalised or service flag on products (staff judge in v1).
- #353 the margin report does not subtract returned lines of items that do not track stock.
- #354 returns list paging and search (shows the latest 200).
- #355 flaky unit-run error (ReceiptScannerBar state update after teardown), not caused by S11; #317 flaky receipt
  test is older.
- For S8 (money page): card and card-to-card refunds are rows in `customer_return_refunds` with `method` and the
  return's `status = 'posted'`; cash refunds are already in the till box.
- A pickup order paid by card at the shop (#346) is refunded in cash or card to card; orders have no card-terminal
  refund.
- A debt entry of kind `return` shows the database reason text ("return N") in the customer's debt list.
