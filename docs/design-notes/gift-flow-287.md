# Design note: gift flow (#287)

A buyer can send an order as a gift: someone else receives it, with a card, chosen packaging and no prices on
the slip. Ilkin delegated the open choices on 2026-12-24 ("Digər işləri də özün qərar verib davam et"); Claude
decided them below and he may veto any. Screens: design canvas, page "temalar", boards Hədiyyə axını (buyer,
admin, phone). A module, off by default, independent of the theme (`docs/rules/09-design.md`).

## 1. Decisions
- **Who pays:** the shop chooses. Default: the sender pays in advance, so the recipient never sees a price. The
  owner may allow "the recipient pays at the door"; then prices cannot be hidden.
- **Courier calls:** the sender first by default; at checkout the buyer may pick the recipient first.
- **Plan:** every shop gets the module during the pilot; free or Pro is decided before the public launch.

## 2. Data (names checked against `schema.snapshot.txt`)
- `order_gifts`, one row per gift order: `order_id` (key), `store_id`, `recipient_name`, `recipient_phone`,
  `card_text` (at most 150 characters, may be empty), `card_from` (empty = anonymous), `hide_prices`,
  `payer` (`sender` | `recipient`), `call_first` (`sender` | `recipient`). Checks: `payer = 'recipient'` means
  `hide_prices = false`. Store-scoped RLS like the other order tables.
- The buyer stays `orders.customer_name` / `customer_phone`; the recipient's address goes in the order's own
  delivery fields, and the address book saves it with `customer_addresses.is_gift`.
- Packaging is an ordinary order line: the owner picks one product whose `track_stock = false` variants are the
  choices (price 0 allowed), as decided on 2026-11-28.
- Switches in `store_settings`: `gift_enabled`, `gift_recipient_can_pay` (both `false` unless set),
  `gift_wrap_product_id`.

## 3. Money
No new money table. Advance payment is today's card-to-card transfer (`order_transfers`, `record_order_transfer`),
so a fully paid order has `order_marks.to_collect = 0` and the courier collects nothing. New guard: a gift order
with `payer = 'sender'` goes `shipped` only when `to_collect = 0`, as service and post orders already do (DL029).

## 4. Who sees what
- Recipient: no message from the shop, no tracking link, no price on the slip or the card.
- Sender: the usual order messages and tracking page.
- Courier: both names and phones, the one to call first on top, "Sürpriz" when prices are hidden.
- Shop: "Hədiyyə" badge in the order list; gift block, printable A6 card and A5 packing slip on the order.

## 5. Build order (one PR each, on `feat/gift-flow-287`)
G1 database and API; G2 storefront (product row, cart switch, checkout block); G3 admin settings, order block
and print; then the branch goes to `main`. Each UI change also updates the design canvas.
