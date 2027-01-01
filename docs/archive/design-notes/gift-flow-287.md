# Design note: gift flow (#287)

A buyer sends an order as a gift: someone else receives it, with a card, packaging and no prices on the slip.
Choices delegated by Ilkin on 2026-12-24, decided by Claude, owner may veto. Screens: design canvas, page
"temalar". A module, off by default, independent of the theme.

## 1. Decisions
- **Who pays:** the shop chooses. Default: the sender pays in advance, so the recipient never sees a price. The
  owner may allow "the recipient pays at the door"; then prices cannot be hidden.
- **Courier calls:** the sender first by default; at checkout the buyer may pick the recipient first.
- **Plan:** every shop gets the module during the pilot; free or Pro is decided before the public launch.

## 2. Data (schema names stay generic, `no-customer-industry-naming`)
- `order_recipients`, one row per gift order: `order_id` (key), `store_id`, `recipient_name`, `recipient_phone`,
  `card_text` (at most 150 characters, may be empty), `card_from` (empty = anonymous), `hide_prices`,
  `payer` (`sender` | `recipient`), `call_first` (`sender` | `recipient`). Checks: `payer = 'recipient'` means
  `hide_prices = false`. Store-scoped RLS like the other order tables.
- The buyer stays `orders.customer_name` / `customer_phone`; the recipient's address goes in the order's own
  delivery fields, and the address book saves it with `customer_addresses.is_gift`.
- Packaging is an ordinary order line: the owner picks one product whose `track_stock = false` variants are the
  choices (price 0 allowed), as decided on 2026-11-28.
- Switches in `store_settings`: `recipient_orders_enabled`, `recipient_pays_enabled` (both off unless set),
  `recipient_wrap_product_id`. Placed by `place_recipient_order`; the API field stays `gift`.

## 3. Money
No new money table. Advance payment is today's card-to-card transfer (`order_transfers`, `record_order_transfer`),
so a fully paid order has `order_marks.to_collect = 0` and the courier collects nothing. New guard: a gift order
with `payer = 'sender'` goes `shipped` only when `to_collect = 0`, as service and post orders already do (DL029).

## 4. Who sees what
The recipient gets no message, tracking link or price. The sender gets the usual messages. The courier sees both
phones, the one to call first on top. The shop sees a "Hədiyyə" badge, a gift block, an A6 card and an A5 slip.

## 5. Build order (one PR each, on `feat/gift-flow-287`)
G1 database and API; G2 storefront (product row, cart switch, checkout block); G3 admin settings, order block
and print; then the branch goes to `main`. Each UI change also updates the design canvas.

## 6. Part 2, G2b (#913, 2026-12-31)
Built after #694, against `main` a637f14. PR 1 (#916, storefront): a row under the product page's buy button, the
cart switch "Bu sifariş hədiyyədir" (one choice with the checkout's switch, `lib/cart/gift-intent.ts`, cleared after the
order; a gift lets go of the buyer's own saved address), and settings rechecked a minute after they were read, so the
gift switches (in `store_settings`, not moving `site_settings.updated_at`) no longer wait 5 minutes.
PR 2 (packaging):
- **Setting:** `store_settings.recipient_wrap_product_id` = a product id, empty for none, picked in Settings › Hədiyyə.
  `services/recipient-wrap.ts` lists its active variants, cheapest first; `GET /site-settings` gives them as
  `gift.wrap` while the module is on. The canvas showed a price list typed in Settings; a product keeps one place for
  prices, stock and reports, so the owner edits the choices on the product instead.
- **Order:** the checkout sends `gift.wrap_variant_id`; the API adds one line of it (`wrapOrderItem`) or answers
  409 `wrap_unavailable` when it is no longer a choice (also when it ran out of stock or was archived; a tracked
  choice with no stock is not listed). In the quote the line may cost 0 and the product may be hidden (sold as on a
  phone order); otherwise it is an ordinary line: the checkout sends it with the coupon check, so coupons, the
  delivery threshold, returns (`order_item_paid_totals`), order edits and reports treat it like any line. Only the API
  adds it to gift orders alone: the database lets a hidden product into any online order when it is that store's
  packaging product (`20261231120000_order_item_wrap_hidden_online.sql`, pgTAP
  `order_item_wrap_hidden_online.test.sql`); same on an empty database and with rows.
- **Free or Pro:** not gated; decided by the owner before the public launch (§1).
