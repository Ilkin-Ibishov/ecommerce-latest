# Design note: data map and main business flows

What the system stores, area by area, and how the main jobs of a shop move through it. Rules come from
`docs/business-rules.md` (section numbers in brackets); who may do each step is in `roles-and-permissions.md`.
Table names were read from `supabase/migrations/` on 2027-01-01 (newest `20261231130100_write_off_loss_person.sql`).
**Exists** = in the database today, **change** = exists but a decided rule needs new columns, **new** = needed by a
decided rule and not built. Approvals today use reason codes on held counter-sale paths, not `approval_requests`.

Contents (grep a heading to jump):

- 1. Data map
  - Store and people
  - Catalog
  - Stock and purchasing
  - Online orders and delivery
  - Counter, money and returns
  - Marketing and content
  - Customer data (§10)
- 2. Main flows
  - F1. Online order (§4)
  - F2. Counter sale (§5)
  - F3. Return and refund (§5)
  - F4. Goods in (§3)
  - F5. Stocktake (§3)
  - F6. Courier cash (§6)
  - F7. Daily cash close (§6)
  - F8. Reservation with deposit (§6)
  - F9. Store life (§7)
  - F10. Staff access (§1)
  - F11. Bundle sale (§11)

## 1. Data map

Every store table has `store_id` and row-level security (§1). Money is `numeric(12,2)` in AZN.

### Store and people
| Table | Holds | State |
|---|---|---|
| `stores`, `store_domains`, `store_settings`, `site_settings` | The store, its host names, settings, branding | exists |
| `store_signups`, `store_counters` | Sign-up reservations; per-store number sequences | exists |
| `users` | People and role (`customer`, `staff`, `courier`, `admin`) | exists; change: owner recovery phone (§1) |
| `store_roles`, `store_role_permissions`, `permissions` | Per-store roles and the permission catalog | exists |
| `otp_requests`, `messaging_credentials` | Sign-in codes; the store's WhatsApp sender | exists |
| `approval_requests` | Seller asks, owner approves: discount, return, cash difference (§5, §6) | new |
| `audit_log` | Who changed what, before and after | exists |
| `counter_settings` | Till limits: `discount_limit_pct`, `allow_above_list`, `above_list_max_pct`, `debt_default_limit`, `debt_overdue_days`, `debt_cap_enabled` / `debt_cap_amount`, `card_to_card_label`, `courier_debt_limit` | exists |

### Catalog
| Table | Holds | State |
|---|---|---|
| `products`, `product_translations`, `product_images`, `product_specs`, `size_guides` | Product and its content; `products.kind` is `single` or `bundle`; `products.status` | exists |
| `product_variants`, `product_option_types`, `product_option_values`, `variant_option_values`, `variant_barcodes` | Sellable variants; stock lives here (§2) | exists |
| `categories`, `category_translations` | Two-level categories with `position` and `is_active` | exists |
| `product_categories` | Product to category link (`products` has no `category_id`) | exists |
| `brand_entries` | Brands | exists |
| `bundle_parts` | Parts of a box product (`box_product_id`, variant, qty, `returnable`) (§11) | exists |
| `bundles`, `bundle_lines` | Old counter-only bundles; kept for old sales (`counter_sale_lines.bundle_id`) | exists |

### Stock and purchasing
| Table | Holds | State |
|---|---|---|
| `stock_movements`, `stock_movement_costs` | Every quantity change, immutable, with reason and user (§3) | exists |
| `variant_costs` | Weighted average cost per variant; opening cost required on create (`set_opening_cost`); `has_unknown_cost_basis` still stored | change: no unknown-cost state (§2) |
| `goods_receipts`, `goods_receipt_lines`, `goods_receipt_costs`, `goods_receipt_line_costs` | Goods in, extra costs spread by value | exists |
| `suppliers` | A name list in v1 (§3): optional on a goods receipt, shown on the product page (#939) | no supplier returns or price lists in v1 |
| `stocktakes`, `stocktake_lines`, `stocktake_line_snapshots`, `stocktake_resolutions`, `stocktake_opening_costs` | Blind counts, two counters, resolutions; each line keeps `created_at` | exists |
| `reservations`, `reservation_payments` | Holds (`hold_type` `deposit`, `cart_hold`, `order_hold`, `assembly`); deposit method on `reservation_payments`; release keeps `release_reason` | change: refund or keep of a deposit after the hold date is not its own record (§6) |

### Online orders and delivery
| Table | Holds | State |
|---|---|---|
| `orders`, `order_items`, `order_status_history`, `order_admin_notes` | Order, lines, status trail, staff notes; `orders.city`, `delivery_method_id` / `delivery_method_name`, `courier_id` | exists; change: per-line refused quantity on `order_items` (§4) |
| `order_calls` | Each staff call on an order (`answered` / `no_answer`) | exists |
| `order_transfers` | Paid-by-transfer mark: amount, who, when; owner void with reason | exists |
| `cart_items`, `wishlists` | Customer cart and wishlist | exists |
| `delivery_methods`, `delivery_method_cities` | Store delivery methods and the cities they reach (§4) | exists |
| `courier_handovers`, `courier_handover_orders`, `courier_debt_writeoffs` | Cash handed over by a courier and the orders it covers; debt; accepted by, owner confirmed by and when, or reopened with a reason (§6) | exists |

### Counter, money and returns
| Table | Holds | State |
|---|---|---|
| `counter_sales`, `counter_sale_lines`, `counter_sale_payments`, `payment_methods` | Counter sales, list and charged prices, payments; methods cash, card, kartdan karta, Borc (`other` inactive) (§5) | exists |
| `counter_customers` | Till customer (name, phone) and optional own `debt_limit` (§5) | exists |
| `counter_debt_entries` | Repayment (amount, method, who), owner write-off with reason, reversal; balance is the sum with debt sales (§5) | exists |
| `order_items.product_price_snapshot`, `counter_sale_lines` prices, `stock_movement_costs.unit_cost` | Prices and unit cost kept on each sale; reports and refunds read only these (§2) | exists, keep |
| `sale_line_parts` | Frozen parts of a sold box: variant, qty, list price, share, cost weight, `returnable` | exists |
| `assembly_batches`, `assembly_confirms`, `assembly_losses`, `assembly_breaks`; assembly holds are `reservations` with `hold_type = 'assembly'` and `assembly_batch_id`; movement reasons `assembly_consume`, `assembly_produce`, `assembly_break` | Box preparing batches: planned, confirmed, lost, ready by, who; reserved parts (§11) | exists |
| `customer_returns`, `customer_return_lines`, `customer_return_refunds` | Returns from counter or online, reason per line, refund method (§5) | exists |
| `cash_closes`, `cash_counts` | Daily blind count by denomination (`cash_counts`), expected, difference, who (§6) | exists |
| `cash_movements` | The fixed list of non-sale cash in and out (§6) | exists |
| `expenses` | Expenses by category, paid from cash (names who paid) or bank; reversal rows, never edited (§6, #279; S8) | exists |
| `bank_settings` | Card commission rate per store, 0–10 % (§6; S8) | exists |
| `bank_payouts` | Per-day payouts: days covered, card total, amount received, commission; reversal rows (§6; S8). Per-payment ticking: open | exists |
| `bank_movements` | Money moved into or out of the bank by the owner, with reason; reversal rows (§6; S8) | exists |
| `bank_checks` | Bank start and balance checks: real balance, expected, difference, reason; a chain like cash closes (§6; S8) | exists |

### Marketing and content
| Table | Holds | State |
|---|---|---|
| `coupons`, `coupon_usages` | Coupons and their uses (§5) | exists |
| `banners`, `pages`, `page_translations` | Storefront content | exists |
| `comments` | Product reviews with rating, approved flag, `moderated_at` (§10) | change: link to a delivered order |
| `notifications`, `admin_inbox_seen` | Owner notifications and what was read | exists |

### Customer data (§10)
Personal data sits on `users`, `orders` (name, phone, address, city) and `reservations` (name, phone). A removal
request clears those fields on closed orders past the return window. In v1 this is done by hand in the database;
the admin button and its `audit_log` entry come after v1.

## 2. Main flows

### F1. Online order (§4)
1. Customer picks a city; checkout shows only active methods that reach it. The server computes the fee and
   checks available stock, then places the order in one transaction (`place_order`). Status `pending`.
2. Seller calls the customer and logs each call. Answer: `phone_verified`. Three calls with no answer: shown as
   "no answer" in the daily list; the owner cancels by hand. A phone or WhatsApp order a seller enters starts here.
3. Before a courier is assigned the order may change (items, address, method); a higher total needs a new phone yes.
   A missing item: swap or remove with the customer's yes, or cancel.
4. Seller assigns a courier: `ready_for_dispatch` (was `courier_assigned`, #493). From here no edits, only cancel and place again.
5. Courier starts the trip: `shipped`. At the door: `delivered`, `refused_at_delivery`, or delivered with refused
   lines. Refused lines and refused orders go back to stock; damaged ones are written off.
6. Cash orders join the courier's hand-over (F6).

### F2. Counter sale (§5)
1. Seller scans or picks items; the screen shows list prices.
2. Seller may change a line price or give a discount. Within the limit (10% default): the sale goes on. Above it, or
   below cost: an approval request goes to the owner's WhatsApp and the screen waits.
3. On hand 0 for an item in the customer's hand: the seller taps "I counted, there are N", which writes a correction,
   then sells.
4. Payment by cash, card, kartdan karta or Borc, mixed if needed; Borc needs the customer's name and phone and stays
   within the debt limit or waits for the owner. The receipt prints as an internal record.

### F3. Return and refund (§5)
1. Find the sale by receipt or order number. Choose lines, quantity and reason; mark change of mind or faulty.
2. Change of mind is allowed within 14 days for unused goods; personalised items and services are refused. Faulty
   goods have no day limit.
3. A seller's return waits for the owner's approval.
4. Undamaged goods go back to stock at the original sale cost; damaged goods are written off.
5. Refund the way the customer paid (kartdan karta back by transfer); a debt sale lowers the debt first. Delivery fee
   only when the whole order comes back.

### F4. Goods in (§3)
1. Seller enters a receipt: lines with cost, extra costs, an optional supplier (#486).
2. Confirm: stock rises, extra costs spread by value, average cost updates. Never edited afterwards.
3. Owner may cancel only while all its quantity is still on hand.

### F5. Stocktake (§3)
1. Owner starts a count. Sellers count blind, each line keeps its count time; the shop keeps selling.
2. Two counts of one item must agree, or be resolved, before confirm.
3. Owner confirms: differences become stocktake corrections.

### F6. Courier cash (§6)
1. At the end of the day the owner or a seller ticks the delivered cash orders the courier hands over and enters the
   amount. A seller's hand-over goes into the box at once and waits for the owner to confirm or reopen it.
2. Short: the gap becomes courier debt. Extra: recorded and marked for the owner to check.
3. Over the debt limit (200 AZN default) the courier gets no new cash orders until settled.

### F7. Daily cash close (§6)
1. Opening amount counted when the box opens.
2. During the day every non-sale cash movement is recorded from the fixed list, with a reason and a name.
3. Close: blind count by denomination, then the expected amount shows. Difference: recount, then a reason; over 5 AZN
   for a seller, the owner approves. The closer leaves a float for tomorrow; the rest is a recorded take-out.

### F8. Reservation with deposit (§6)
1. Seller holds an item for a customer until a date; on-hand stays, available drops.
2. Deposit taken by a recorded method and counted in that day's totals.
3. Pick-up: the deposit is part of the payment. Cancel before the date: full refund the same way. After the date: the
   owner refunds or keeps it with a reason.

### F9. Store life (§7)
1. Sign-up with a verified phone, store `provisioning`, then active with a 14-day trial.
2. Trial ends without a plan: store pauses (503 page, admin works, no orders).
3. Owner picks a plan, pays by transfer, presses "I paid": 3 days open while the platform owner checks. No transfer
   found: pause with the reason shown.
4. Delete: 30 days soft-deleted, export offered, then purged.

### F10. Staff access (§1)
1. Owner adds a person by phone and picks a role; they sign in with a one-time code.
2. Removing a person ends their sessions and returns their deliveries to the owner.
3. Owner lost their phone: the recovery phone signs in; if both are lost, the platform owner checks identity and
   changes the number, logged.

### F11. Bundle sale (§11)
1. Owner plans a batch of N boxes; stocked parts are reserved, all or none.
2. Owner or seller confirms finished boxes in steps; each confirm moves parts out and boxes in at summed cost; damaged
   parts are written off from the reservation. The owner closes the batch and the rest is released.
3. A box sells, reserves and counts like a single item. On sale: freeze the box cost, parts, list prices and the
   one-box split in `sale_line_parts`.
4. Whole box back unopened or refused whole: box stock. Partial return or refusal: parts at their shares, to part stock.
