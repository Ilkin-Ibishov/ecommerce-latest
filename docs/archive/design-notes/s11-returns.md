# Design note: S11 returns

Spec `docs/archive/tasks/s11-returns.md`. Decided by Claude under Ilkin's delegation (2026-12-13 20:55); the owner may
veto (`docs/decisions.md`, S11 row).

## 1. Tables
- `customer_returns`: one per return. `source` counter_sale or order, `sale_id` or `order_id`, store-wide
  `return_number` (`next_store_counter(store, 'customer_return')`), `status` posted, needs_owner or rejected,
  `refund_total`, `fee_refund`, `order_method` (cash or card_to_card, orders only), `request_key` and `payload_hash`
  (Idempotency-Key), `created_by`, `posted_at`, `resolved_by/at`, `reject_reason`.
- `customer_return_lines`: `line_no` (till line) or `order_item_id` (order line), variant, quantity (whole units),
  reason change_of_mind, faulty or damaged, `refund_amount`.
- `customer_return_refunds`: one row per method (cash, card, card_to_card, debt), written only when the return posts.
- All three append-only (guard triggers, ST161), store_id immutable, RLS: the owner sees all, a seller their own.
  Written only by SECURITY DEFINER functions; `counter_debt_entries` gets kind `return` with `return_id`.

## 2. One plan for preview and posting
`customer_return_plan(payload, actor, lock)` checks every rule and prices every line. `preview_customer_return` and
`create_customer_return` both call it, so the screen shows exactly what will post. Rules it checks: source posted or
delivered (ST164), quantity left per line counting posted and waiting returns (ST166), 14 Baku days from the sale's
posting or the order's delivery for change of mind and damaged (ST165; faulty has no limit), a gift box whose parts
changed since the sale is refused for change of mind (ST167), a transfer back never above what is refundable (ST168).

## 3. Money
- Till line: the line's net total for k units with cumulative rounding (earlier returns' amounts are subtracted, the
  last unit takes the rest). Split by `counter_return_split`: the debt leg first, capped by what the leg paid less
  earlier debt refunds and by the customer's balance; then card, card to card and cash, each capped the same way; the
  rest (debt already repaid) in cash.
- Order line: the line's paid share (`order_item_paid_totals`: the coupon spread over non-box lines by line total,
  largest line takes the rounding) for k units, one method picked by staff. The delivery fee is added once the
  whole order is back, counting waiting returns. A transfer back is a return with no lines.
- Cash refunds leave the cash box: `cash_box_totals` gets `return_refund_cash` (S7 left this to S11). Card and card
  to card refunds are for S8's money page; a debt refund moves no money.

## 4. Stock
A till unit comes back at the cost its sale movement went out at (`correlation_id`), an order unit at its order cost
(cost engine). Faulty and damaged units are written off in the same step (`damage_write_off`, reference
`customer_return`, note `faulty: return N` / `damaged: return N`), so they never reach the shelf and the loss report
shows them apart. A line that does not track stock, or moved no stock when sold, is refunded with no movement. A
whole gift box comes back to box stock.

## 5. Approval
The owner's return posts at once. A seller's waits (`needs_owner`): its units count as taken, nothing moves until
the owner approves (stock and money dated then; the split is computed then) or rejects with a reason (ST163 once
decided). Approval re-checks that the source is still returnable and the fee and transfer caps still hold.

## 6. API and screens
`/admin/returns` (list, create with Idempotency-Key), `/admin/returns/source`, `/admin/returns/preview`,
`/admin/returns/:id`, `/:id/approve`, `/:id/reject` (owner only). Screens: returns list (waiting first), new return
(lookup by receipt number or order id, lines, reason, the order's method and transfer, money shown before saving),
return page with approve and reject. Return links on the sales list, the receipt and the order page.
