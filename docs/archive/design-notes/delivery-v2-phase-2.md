# Design note: delivery v2, phase 2 (epic #515, issues #500 to #505)

Phase 2 of epic #515 gives an order a precise address: details (entrance, floor), a saved address book, a Google
Maps pin, map links by coordinates, address changes after ordering and a pasted WhatsApp location. This note fixes
the data shape for the whole phase and the exact plan for #500, so later issues build on one agreed shape. Spec:
the delivery technical document, sections 7.1, 7.2, 9 and 12.2. Owner decisions are in the epic (Q-07: one platform
Google account, budget alerts and quotas, text fallback).

Status: written 2026-12-19. The owner asked for phase 2 to be built continuously, so #500 is built in its own PR
right after this note; each later issue gets its own PR, and any change asked here is carried into the open PRs.

## 1. Problem

The address is one free-text field (`orders.delivery_address`, `orders.city`). Couriers phone the customer for the
entrance and floor (G-12), search the text in a map app and often land in the wrong place (G-11), and returning
customers type the address again on every order (G-13).

## 2. Phase 2 shape (agreed once, built issue by issue)

| Issue | What lands | Main objects |
|---|---|---|
| #500 | Address details on the order | `orders.building`, `entrance`, `floor`, `apartment`, `landmark`; `apply_order_address(order, jsonb)`; trailing `p_address jsonb` on the four placement functions |
| #501 | Address book | table `customer_addresses`, `orders.customer_address_id`, `/profile/addresses`, save on the first order |
| #502 | Map pin at checkout | `orders.delivery_lat`, `delivery_lng`, `address_source`, `place_id`; store setting `pin_required`; browser key from env |
| #503 | Map links by coordinates | storefront helper only; courier API adds coordinates on open orders |
| #504 | Address change after ordering, courier pin fix | `update_order_address(...)`, table `order_address_changes`, courier fix columns |
| #505 | Pasted WhatsApp location on phone orders | API link parser; short Google links resolved on the server |

Order of work: #500 → #501 and #502 (independent of each other) → #503, #505 → #504. Nothing here touches the
status enum, `set_order_status`, the courier assignment functions or `order-status.ts`, which phase 1 owns.

### 2.1 One address object, passed once

Every address field reaches the database as one `jsonb` argument, `p_address`, added last with `DEFAULT NULL` to
`place_order`, `place_manual_order`, `place_order_with_delivery` and `place_manual_order_with_delivery`. One internal
function, `apply_order_address(p_order_id, p_address)`, copies the keys it knows onto the order in the same
transaction (as `apply_order_delivery` already does for city and method). #501 and #502 then add keys and columns
and change only `apply_order_address`, not the four signatures again.

Alternative considered: one new parameter per field. That changes the four signatures in #500, #501 and #502 and
grows each call to 20 arguments; the object keeps one change.

Adding a parameter to a function means a new signature, so each of the four is dropped and created again with its
latest body, `SECURITY DEFINER`, `search_path` and grants unchanged (`service_role`, `store_api`). The wrappers call
the base functions by position; the new argument is passed through.

### 2.2 API

One reusable schema, `AddressDetails` (`building`, `entrance`, `floor`, `apartment`, `landmark`, each optional,
nullable, at most 100 characters). `CreateOrderRequest` and `ManualOrderRequest` take `address_details`; the
courier order and the customer order views return it. #502 adds `lat`, `lng`, `address_source` to the same object.

### 2.3 Google Maps (#502)

- Browser key from `VITE_GOOGLE_MAPS_BROWSER_KEY`. No key, a load error or a used-up quota leaves checkout on the
  text address (`address_source = 'text'`). No real key is committed; `.env.example` carries a placeholder.
- The script loads only when the address step opens. Places Autocomplete limited to `AZ`, session tokens, fields
  `location` and `formattedAddress` only.
- Billing, budget alerts (50/90/100 %), daily quotas and key restrictions are set in Google Cloud, not in code. A
  checklist goes into `docs/knowledgebase/` with the PR; the owner applies it before launch.
- Database CHECK keeps a pin inside Azerbaijan's box (lat 38.3 to 41.95, lng 44.7 to 50.9).

## 3. #500 in detail

### 3.1 Columns

`orders.building`, `orders.entrance`, `orders.floor`, `orders.apartment`, `orders.landmark`: `text NULL`, each with a
CHECK `char_length(...) BETWEEN 1 AND 100`. Free text, because floors read "zirzəmi" or "5/9" and buildings
"12A". Empty strings are stored as NULL by `apply_order_address` (trimmed first), so the CHECK never sees "".

### 3.2 Functions

`apply_order_address(p_order_id uuid, p_address jsonb) RETURNS void`, `SECURITY DEFINER`, `search_path ''`,
executable by no client role (only the placement functions call it). A NULL or non-object argument changes
nothing. Unknown keys are ignored. It updates only the five columns.

The four placement functions call it right after the order row exists (`place_order`, `place_manual_order`), and
the wrappers pass `p_address` through.

### 3.3 Migrations (one concern each, dated after phase 1's `20261219130400`)

1. `orders` detail columns and CHECKs. No backfill: old orders keep NULL and show as today.
2. `apply_order_address`.
3. The four placement functions with `p_address` (drop and create, grants restored).

Empty database: all three apply, no rows touched. Database with orders: columns are nullable, nothing changes for
existing rows.

### 3.4 API and screens

- `openapi.yaml`: `AddressDetails`; `address_details` on `CreateOrderRequest`, `ManualOrderRequest`, `CourierOrder`.
  Codegen.
- `POST /orders`, `POST /admin/manual-orders`: pass the object to the RPC as `p_address`.
- Courier: `GET /courier/orders` returns `address_details` only while the order is open, like the phone (BR-19).
- Checkout and the phone order form: a row of five optional fields under the address, collapsed under "Add
  entrance, floor, apartment" on small screens. Only the text address stays required.
- Admin order page and the customer's order page read the columns directly (as they read the address today).
- Courier card shows the details under the address. AZ, RU, EN texts.

### 3.5 Not in #500

Editing details after the order (staff edit form, `edit_order`) is #504. Until then, `edit_order` changes the text
address and leaves the details as placed.

### 3.6 Tests

- pgTAP `order_address_details.test.sql`: details saved by both placement paths, trimming and empty to NULL, the
  100 character CHECK, a NULL object, unknown keys ignored, `apply_order_address` not executable by
  `authenticated` or `anon`.
- Unit: API passes `p_address` (online and manual), courier hides details on finished orders, the storefront
  formatter shows only filled fields.
- `pnpm db:rebuild --skip-api`, snapshot committed; `typecheck`, `test:unit`, `audit:invariants`.

## 4. Shared files with phase 1

`lib/api-spec/openapi.yaml`, the generated clients, `supabase/schema.snapshot.txt`, the Supabase types and
`routes/courier.ts` are also edited by phase 1. Phase 2 changes there stay small and additive; whichever PR merges
second rebases and regenerates.

## 5. Questions for the owner

None blocking. Defaults taken: details are free text up to 100 characters each; details are not editable after
the order until #504.
