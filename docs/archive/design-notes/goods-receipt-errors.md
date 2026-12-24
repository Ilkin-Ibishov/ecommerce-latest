# Design note: error prevention on a goods receipt

A wrong cost, a product scanned twice and text forgotten in the search box should be seen before a goods receipt is
confirmed, because a confirmed one is never edited. The owner approved the technical document on 2026-12-22; this note
keeps what the code cannot say.

## 1. Decisions

- **The database decides what joins** (`add_goods_receipt_line`), under a lock on the receipt. The screen cannot: a seller's
  screen does not know the costs, and two screens can enter the same product at once.
- **Joining needs an entry id.** The entry bar repeats a line whose answer was lost. While every request made a line, a
  repeat could be seen; a quantity that grew twice could not. The id is kept on the line (`entry_ids`) and leaves with it.
  A request without an id makes a line, as before, so an older screen on a newer API behaves as it did and the API and
  the store can be deployed in either order.
- **A typed cost joins only for `money.view`** (`p_match_cost`). A joined line would answer "is this the cost?" with yes.
- **"Last purchase" is the invoice cost** of the newest confirmed receipt, without extra costs: the number next to it is
  read from an invoice too.
- **The final cost is read, not computed**, from the cost row the receipt's movement froze.

## 2. Limits kept on purpose

- Editing a line in the table never joins two lines; a row must not vanish under the person typing in it.
- Lines already double in a draft stay double.
- A quantity typed in the table while another person scans the same product wins over the scan, as any later save does.

## 3. Migrations and existing data

`20261223100000` adds an empty array column and a function, `20261223100100` two read functions. No row is written or
rewritten: the same on an empty database and on one with receipts. Database first, then the API.
