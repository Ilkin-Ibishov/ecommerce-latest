# Design note: roles and permissions (#276)

Who may do what in a store's admin. The rules behind it are in `docs/business-rules.md` §1, §5 and §6, decided on
2026-12-13 under the owner's delegation. This note is the full list the API and the admin menu follow.

## 1. Roles

| Role | In code today | Who |
|---|---|---|
| Owner | `admin` | The store's owner. One per store, plus an optional recovery phone. |
| Seller | `staff` | Works the counter and handles orders and stock. |
| Courier | `courier` | Delivers orders and hands over cash. Sees nothing else. |
| Customer | `customer` | Storefront only; no admin access. |

A person has one role per store. The owner adds and removes staff and picks their role.

## 2. Permissions

✓ allowed · ◐ allowed within a limit or with the owner's approval on the phone · — not allowed

| Area | Action | Owner | Seller | Courier |
|---|---|---|---|---|
| Counter | Sell, take cash, card or kartdan karta | ✓ | ✓ | — |
| Counter | Sell on debt (Borc) | ✓ | ◐ up to the customer's debt limit, with no overdue debt and the store's total under its cap; otherwise the owner approves | — |
| Counter | Change the default debt limit, one customer's limit, the overdue days or the store-wide debt cap | ✓ | — | — |
| Customers | Take a debt repayment | ✓ | ✓ | — |
| Customers | Write a debt off | ✓ | — | — |
| Counter | Change a line price or give a sale discount | ✓ | ◐ within the discount limit | — |
| Counter | Sell above the standard price | ✓ | ◐ when the store allows it, up to the owner's maximum | — |
| Settings | Allow selling above the standard price, set its maximum | ✓ | — | — |
| Counter | Sale total below cost | ✓ (flagged) | ◐ owner approves | — |
| Counter | Return or refund | ✓ | ◐ owner approves | — |
| Cash | Open the box, count and close the day | ✓ | ✓ | — |
| Cash | Close with a difference over 5 AZN | ✓ | ◐ owner approves | — |
| Cash | Owner take-out or top-up | ✓ | — | — |
| Cash | Enter or void an expense | ✓ | — | — |
| Cash | Settle courier cash | ✓ | ◐ accepts, the owner confirms | — |
| Cash | See the money page (sales totals, profit, cash box, bank balance, card money in transit) | ✓ | — (sees only "Close the till" and their own sales) | — |
| Cash | Mark card money received, check the bank balance | ✓ | — | — |
| Orders | See all orders | ✓ | ✓ | own assigned only |
| Orders | Confirm by phone, log a call | ✓ | ✓ | — |
| Orders | Mark an order "paid, transfer" | ✓ | ✓ | — |
| Orders | Edit before a courier is assigned | ✓ | ✓ | — |
| Orders | Assign a courier | ✓ | ✓ | — |
| Orders | Deliver an order themselves and hand it over (#494) | ✓ | ✓ while self-delivery is on | — |
| Orders | Hand a Bolt, Wolt or post order to the service (#495) | ✓ | ✓ | — |
| Orders | Record a failed delivery attempt (#496) | ✓ | ✓ | ✓ their own order |
| Orders | Send a failed order out again (#496) | ✓ | ✓ until the store's limit of attempts | — |
| Orders | Cancel a failed order and say who caused it (#496) | ✓ | — | — |
| Orders | Move a courier's ready orders to someone else in one step (#498) | ✓ | ✓ | — |
| Orders | Move a courier's orders on their way, with a reason (#498) | ✓ | — | — |
| Orders | Mark delivered, refused or partly refused | ✓ | ✓ | own assigned only |
| Orders | Cancel, with a reason; also on its way (#497) | ✓ | — | — |
| Orders | Change the items at packing for a missing or damaged item; writes them off (#499) | ✓ | — | — |
| Reservations | Create, take a deposit, fulfil | ✓ | ✓ | — |
| Reservations | Release after the hold date (refund or keep the deposit) | ✓ | — | — |
| Stock | Goods receipt: enter and confirm | ✓ | ✓ | — |
| Stock | Cancel a goods receipt | ✓ | — | — |
| Stock | Count in a stocktake | ✓ | ✓ | — |
| Stock | Confirm a stocktake | ✓ | — | — |
| Stock | Write off | ✓ | — | — |
| Stock | One-tap correction at the counter when on hand is 0 | ✓ | ✓ (logged) | — |
| Catalog | Products, categories, bundles: create and edit | ✓ | ✓ | — |
| Catalog | Change list prices | ✓ | — | — |
| Catalog | Create or edit a bundle (parts, price) | ✓ | — | — |
| Counter | Sell a bundle (never below its price) | ✓ | ✓ | — |
| Stock | Plan, close or cancel a box preparing batch | ✓ | — | — |
| Stock | Confirm prepared boxes, record a part damaged while preparing | ✓ | ✓ | — |
| Stock | Break boxes back into parts | ✓ | — | — |
| Catalog | See cost price | ✓ | — | — |
| Marketing | Coupons, banners, pages | ✓ | — | — |
| Marketing | Approve or hide reviews | ✓ | ✓ | — |
| Reports | Sales totals | ✓ | own sales only | — |
| Reports | Margin, profit, stock value, expenses | ✓ | — | — |
| Store | Settings, delivery methods, WhatsApp, plan and billing | ✓ | — | — |
| Store | Add or remove staff, change roles | ✓ | — | — |
| Store | Connect or remove the shop's own domain | ✓ | — | — |
| Store | Audit log | ✓ | — | — |
| Customers | Remove a customer's personal data on request (after v1; by hand in v1) | ✓ | — | — |

## 3. Owner approval on the phone

A ◐ action that needs approval sends the owner a WhatsApp approval request (already a notification switch, §4). The
seller's screen waits with the request open. A request never expires: it stays open until the owner approves or
declines it, or the seller withdraws it (the sale then goes on without the change, or is dropped) [Ilkin 2026-12-13]. The owner approves or declines in the admin on their phone; the
decision, the owner and the time are kept on the sale, return or close. No approval by password or PIN typed on the
seller's device.

## 4. Courier view

A courier signs in like other staff and sees one screen: their assigned orders for today with address, items, amount
to collect and the customer's phone (hidden 24 hours after delivery). Actions: start delivery, delivered, refused,
partly refused (per line), and a note. Their cash to hand over and their debt are shown read-only.

## 5. Audit log

Every action marked ◐, every owner-only action in §2 and every role change writes one audit row: who, what, before
and after values, when. Kept as long as the store exists.

## 6. Open

- Whether a seller may change list prices for one product line when stock arrives at a new cost. Today: owner only.
- The default discount limit (10%) should be checked with the first shop after a month of sales.
