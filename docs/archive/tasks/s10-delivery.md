# Slice S10: Delivery

Status: done (PR for branch `claude/s10-delivery`)
Plan row: `docs/planning/v1-slices.md` S10. Depends on: S9 (manual orders, edit before a courier), S2 (courier role).
Design: `docs/archive/design-notes/s10-delivery.md`. Owner gates G1 and G4 are covered by Ilkin's delegation of
2026-12-13 20:55 ("all decisions yours"); every decision is in `docs/decisions.md`.

## Purpose
Today staff type a delivery fee on each order after it is placed, there is no city on an order and nobody is named
as its courier; a courier who signs in sees a placeholder. After S10 the owner lists delivery methods with their
prices and cities, the customer picks a city and a method at checkout and the fee is computed, staff hand an order
to a named courier, and the courier works their deliveries on their own phone screen.

## Rules this slice builds
- §4: delivery methods as in dukanim.az (price, free over, days, cities reached, pickup, active, order); a fixed
  list of 73 cities; the customer sees only methods that reach the chosen city; the fee is computed and copied onto
  the order and never typed by hand; the free-over amount is per method.
- §4: before a courier is assigned staff may change city and method; the server recomputes fee and total; a total
  that goes up asks the customer to confirm again (closes S9 audit finding 6 for the typed fee too).
- §4: pickup reuses the statuses: `courier_assigned` reads "ready", `delivered` reads "handed over".
- §1 and roles note §2, §4: owner and seller assign a courier; the courier sees only their orders, marks started,
  delivered, refused or partly refused, adds a note; the phone is gone 24 hours after delivery; a courier removed
  from staff leaves their open deliveries without a courier for the owner to reassign.

## Acceptance criteria
1. The platform has 73 cities in 13 groups (design note §1); everyone can read the list.
2. The owner creates, edits, reorders, switches off and deletes delivery methods. Name is required; price ≥ 0; free
   over > 0 or empty; days 0–60 with latest ≥ earliest, both or neither; "only chosen cities" needs at least one city
   from the list. A seller can read methods but not change them. Refused input changes nothing.
3. On a store with no method, the owner adds the ready-made set in one step (4 methods, design note §1); the step is
   refused once the store has any method.
4. Checkout on a store with methods: the customer picks a city and sees only active methods that reach it, in list
   order, with each fee. Placing the order needs a city and a method that is active and reaches it; the fee is the
   price, or 0 when the goods after discount reach "free over"; the order keeps city, method, method name, pickup
   flag and fee. A stale fee or method answers 409 with the new prices; nothing is saved.
5. A store whose methods are all switched off takes no online or phone order (409 `no_delivery_method`); the admin
   says "Hələ çatdırılma üsulu yoxdur. Müştərilər sifariş verə bilməz." and the setup checklist keeps its delivery
   step open until a method is active.
6. A store with no method row at all (made before S10) keeps the old store fee rule until the owner adds a method.
7. A phone or WhatsApp order (S9) takes a city and a method the same way, with the fee computed.
8. Before a courier is assigned, staff change city or method or goods: the fee and total are recomputed by the
   database; when the total rises above what the customer agreed to, the order is marked "confirm again" and cannot
   be assigned until an answered call.
9. A fee typed on an order with a method is refused. On an older order without a method, a typed fee that raises a
   `phone_verified` order's total marks "confirm again", so a fee and courier step in one call is refused.
10. Owner or seller assigns a courier (a staff member with the courier role in this store) to a `phone_verified`
    delivery order: courier and `courier_assigned` are saved in one step with the stock steps of S4; a non-courier,
    a pickup order or an order in another status is refused and nothing changes. While `courier_assigned` the
    courier can be changed. A delivery order with a method cannot reach `courier_assigned` without a courier; a pickup
    order reaches it with none ("ready").
11. A seller may move an order to `phone_verified`, `shipped`, `delivered` (with refused lines) and
    `refused_at_delivery`; cancel and a typed fee stay with the owner.
12. A courier signing in sees "My deliveries": their `courier_assigned` and `shipped` orders and the ones they
    finished in the last 24 hours, each with number, name, phone, city, address, method, lines (title and quantity),
    amount to collect (total minus non-voided transfers, never below 0) and notes; no cost, stock or other orders.
13. The courier starts a delivery (`shipped`), marks delivered, refused or partly refused (per line) and saves a note
    on their own orders only; another courier's order or a finished one answers 404 or 409 and nothing changes.
14. Changing a courier's role away from courier clears them from their `courier_assigned` and `shipped` orders.
15. Order list and detail show city, method and courier; the detail lets owner and seller pick the courier.

## Not in this slice
Courier cash hand-over and the courier debt limit (S7); returns and refunds (S11); dropping the old fee settings
columns (after v1, design note §6); the courier's WhatsApp receipt; routes or maps.

## Changes made while building
- The 73 cities are two immutable functions (`delivery_cities()`, `is_delivery_city()`), not a table: the tenant
  invariant gives every table a `store_id`, and the list is the same for every store.
- A seller may also move an order along (`phone_verified`, `courier_assigned`, `shipped`, `delivered`,
  `refused_at_delivery`) and walk a pickup order through ready, collecting and handed over. Cancel and a typed fee
  stay with the owner (403 `owner_only`).
- A typed fee on an order with a method is refused (DL010). On an old order a fee that raises the total marks
  "confirm again" only when a fee was already set; the first fee does not (S9 audit finding 6).
- The courier's screen marks a delivery whole: delivered or refused. Partial refusal per line stays on the seller
  and owner desk; the API takes `refused_lines` from the courier too.
- A courier written straight to an order row must be a courier of the store (audit).
