# Design note: roles and permissions (#276; store roles since #544)

Who may do what in a store's admin. Since RBAC v1 (epic #544, approved by Ilkin 2026-12-20) the owner gives each
employee a store role: a set of permission keys. The rules behind it are in `docs/business-rules.md` §1, §5 and §6.
The full design, with the route, function and policy maps, is `docs/archive/design-notes/rbac-v1-full.md` (summary:
`docs/archive/design-notes/rbac-v1.md`); "spec §n" below points there. The code is the source of truth: keys in
`lib/common/src/permissions.ts`, templates in `supabase/migrations/20261221100000_rbac_catalog.sql`, the route map in
`artifacts/api-server/src/lib/route-permissions*`, the menu in `artifacts/store/src/pages/admin/admin-layout/modules.ts`.

## 1. Roles

| Role | In code (`users.role`) | Who |
|---|---|---|
| Owner | `admin` | The store's owner. One per store, plus an optional recovery phone. Holds every key; never locked out. |
| Employee | `staff` + `users.store_role_id` | Has exactly one store role. A new employee gets the store's default role "Satıcı" (database trigger, S32). |
| Courier | `courier` | Delivers orders and hands over cash (§4). A system role with no keys. |
| Customer | `customer` | Storefront only; no admin access. |

A store role is a copy of a read-only template; editing a template never changes copies (S12). Only the owner creates,
edits and deletes roles (S3), at most 20 per store (S27); a role with members cannot be deleted (S7). Someone with
`employees.manage` adds, moves and removes employees only within the subset rule (spec §11): never the owner, never
themselves, never a stronger person or a peer who also manages employees, never into a role stronger than their own; a
courier counts as `orders.manage` + `money.manage`.

## 2. Permission keys and templates

Module keys, each `view` / `manage` (`manage` needs `view`): `products`, `stock`, `counter`, `orders`, `money`, `coupons`,
`storefront`, `employees`; `customers.view` (view only). Sensitive keys:

| Key | Lets the holder |
|---|---|
| `refunds.approve` | approve or reject returns, void a till sale, release an expired reservation, see everyone's returns |
| `money.out` | any expense, reverse money entries, write debts off, waive courier units, void a transfer |
| `discounts.override` | sell past the seller limits (discount, above list, below cost, debt), approve waiting till sales |
| `stock.adjust` | confirm stocktakes, opening count, write off, cancel a goods receipt, delete suppliers, reorder list |
| `orders.cancel` | order overrides: cancel (also on its way), cancel a failed order, move orders on their way, address after dispatch, redeliver past the limit |
| `orders.delivery_fee` | change an order's delivery fee (in no template, S13) |
| `reviews.moderate` | approve or hide reviews |

| Template (AZ name) | Keys |
|---|---|
| Seller (Satıcı, the default role) | `stock.*`, `counter.*`, `orders.*`, `reviews.moderate`: exactly what `staff` could do on the server before RBAC (S31) |
| Cashier (Kassir) | `stock.view`, `counter.*` |
| Order desk (Sifariş operatoru) | `products.view`, `stock.view`, `orders.*` |
| Stockkeeper (Anbardar) | `products.view`, `stock.*`, `stock.adjust` |
| Marketer (Marketoloq) | `products.view`, `coupons.*`, `storefront.*`, `reviews.moderate` |
| Accountant (Mühasib) | `counter.view`, `orders.view`, `money.*`, `money.out` |
| Manager (Menecer) | every key but `employees.manage`, `money.out`, `orders.delivery_fee` |

Limits stay rules, not keys (S41): the base key acts within the store's limit (discount limit, debt limits, the 5 AZN
close tolerance, delivery attempts, today's cash expense only), the stronger key lifts it. Cost, margin and all
cashiers' sales need `money.view`.

Owner only, not delegable in v1 (spec §4.4): store and site settings, domain, WhatsApp, plan; till settings, delivery
methods, bank commission, one customer's debt limit (BA-4); roles; an employee's password reset; audit log, exports,
the owner's order notes and an order's notification log (BA-5); the activity feed. Also changing an order's items at packing
for a missing or damaged item, which writes them off (#499, merged after the spec; `edit_packed_order` checks the owner
role, `OR019`). Whether a key should open it is an open question (§8).

## 3. Approvals

Someone with the approving key acts directly. Someone with only the base key creates a request that waits ("Təsdiq
gözləyir"); anyone with the approving key, and always the owner, approves or declines it in the admin (S29). The
decision, who made it and when are kept on the sale, return, hand-over or close. A request never expires [Ilkin
2026-12-13]. In-app only: no WhatsApp approval message in v1 (BA-2), no approval by password or PIN typed on the
employee's device, no four-eyes rule (BA-3).

## 4. Courier view

A courier signs in like other staff and sees one screen: their assigned orders for today with address, items, amount
to collect and the customer's phone (hidden 24 hours after delivery). Actions: start delivery, delivered, refused,
partly refused (per line), and a note. Their cash to hand over and their debt are shown read-only.

## 5. Audit log

Every action that waits for approval and its decision, every owner-only action, every role change of a person and
every store role created, edited or deleted (with its name and keys, S33) writes one audit row: who, what, before and
after, when. Kept as long as the store exists.

## 6. Rollout (the owner's step)

Permission checks are always on. Only the role editor (create, edit, delete roles) is switched by the API variable
`RBAC_ROLE_EDITOR`: `off` (default), `all`, or store ids separated by commas (S39). While it is off for a store, every
employee keeps the default role. Opening it is the owner's ops step: 2–3 pilot stores first, then `all` (S40). Once a
store has a custom role, only forward fixes: reverting the API, database-function or RLS phases would make every
employee a full seller again (S40, spec §14.2). Send §7 to sellers when the permission-based menu goes live.

## 7. Release note for sellers (BA-1)

The default role changes no right, but the menu now shows four screens the server already allowed a seller and the
old menu hid, and two new counts (BA-9). The owner sends it in their own words or as is; nothing sends it automatically.

AZ: «Salam! Admin paneldə menyu yeniləndi. İndi bu bölmələri də görəcəksiniz: Anbar → «Mal qəbulu» və
«Təchizatçılar», Məhsullar → «Kateqoriyalar», Müştərilər → «Rəylər». Hüquqlarınız dəyişməyib, bu bölmələr sadəcə
indi menyuda görünür. Menyuda yeni sifarişlərin və yoxlanmamış rəylərin sayı da çıxacaq. Sualınız olsa, mənə yazın.»

RU: «Здравствуйте! В админ-панели обновилось меню. Теперь вы увидите и эти разделы: Склад → «Приёмка товара» и
«Поставщики», Товары → «Категории», Клиенты → «Отзывы». Ваши права не изменились, эти разделы просто теперь видны в
меню. В меню также появится число новых заказов и непроверенных отзывов. Если есть вопросы, напишите мне.»

If the owner does not want this, once the role editor is on they remove `reviews.moderate` (hides Reviews) or
`stock.manage` (no receiving, supplier or category edits; hides Categories) from their Satıcı role.

## 8. Decided after the v1 QA (2026-12-21)

Decided by Claude as product owner under Ilkin's request of 2026-12-21 ("answer the PO questions yourself, as PO and
as a shop owner"); the owner may veto any line. The QA report is kept outside the repo.

- **Variant create** keeps `products.manage` + `money.view` (spec §4.1/§5.2 said `stock.manage`): a new variant gets a
  price and a cost, and costs are `money.view`; the old seller could not do it either.
- **`/admin/me` fails with 5xx or a network error:** the panel keeps the Seller menu until the next focus or
  navigation, so the till still opens during a short outage; the API still refuses what the role lacks.
- **The Seller sees the Customers module with its Reviews tab only** (BA-1). Kept for v1; look at the name again with
  the pilot shops.
- **`set_order_status` has no key check in the database** (Appendix B #60): kept for v1. The API checks the keys, the
  function is not callable from the browser, and couriers use it. A check in the database is v1.1 hardening.
- **Reservation below the list price:** only gift boxes are held to the list price today, so a seller can hold a normal
  item below it. This was so before RBAC; it should follow the till rule (a cut over the seller's limit waits for
  `discounts.override`). A bug of its own, outside RBAC v1.
- **Role names** compare with `lower()`, so "SATICI" and "Satıcı" count as two names. Accepted for v1: only the owner
  names roles.
- **A blank or over-long role name** gets 400 `invalid_input` from the API (OpenAPI limits 1–60); the database CHECK
  (`23514`) is only reached by a direct call, which the browser cannot make. No change.
- **With the role editor flag off** the Roles tab shows the default role only, also when custom roles from an earlier
  "on" still apply. Rare (S40 is forward-only); showing them read-only is v1.1.
- **Making someone the owner** is stopped by `ST044` (one owner per store), not by a §11 code. Kept: owner transfer is
  its own flow, not team management.
- **16 tables still grant browser writes with no write policy** (`audit_log`, `counter_sales`, `stock_movements`,
  `users` and others); every write is refused by RLS. Revoking the grants is v1.1 hardening, not a pilot change.
- **Margin routes** (`GET /admin/reports/margins`, `GET /admin/margins`, missing from Appendix A) need `money.view`.
- **#499 packing edit** stays owner only in v1 (it changes the customer's total and writes stock off); opening it to
  `orders.manage` + `stock.adjust` is for after the pilot.

Still open: whether a seller may change list prices when stock arrives at a new cost (today `products.manage`), and the
default 10% discount limit, to check with the first shop after a month of sales.
