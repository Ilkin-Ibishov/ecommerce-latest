# Design note: large invoices and control on goods receipts

A new product or supplier on an invoice, an unreadable receipt number and a receipt that has to be typed again after a
mistake stop the work at the door. The owner approved the technical document on 2026-12-23; this note keeps what the code
cannot say.

## 1. Decisions

- **The number is a column default**, not a trigger and not made in the API. An API that still sends its own number is not
  overruled, so the migration can go first. `next_goods_receipt_number()` is `SECURITY DEFINER` because `store_api` may not
  touch the counters; it takes no argument, so a caller can only use up a number of their own store. It passes over numbers
  the store already holds: demo receipts were typed in as `GR-2026-0001`, and meeting one stopped every new receipt.
- **The reversal reason has no column.** `reverse_goods_receipt` writes it into the note of every movement it makes, after a
  fixed start; the API reads it from there. So receipts reversed long ago show it too. Whoever changes that note's text
  changes `reversalReason()` in `receipts-shared.ts` as well.
- **One new draft per reversed receipt**, held by a lock and a unique index: two people pressing at once get the same draft.
  Deleting the draft frees the place. Costs are copied inside the database, so a seller can make the draft and reads none.
- **The list adds up in the database.** The API used to ask for the cost of every line on the page by id, in the address,
  which grows with the invoices and stops at the server's row limit.

## 2. Migrations and existing data

`20261223110000` numbers, `20261223110100` the copy, `20261223110200` the totals, `20261223110300` used
numbers passed over. No existing row is written: the same on an
empty database and on one with receipts. Database first: the new API sends no number, so without the default no receipt could
be made. API and store in any order.
