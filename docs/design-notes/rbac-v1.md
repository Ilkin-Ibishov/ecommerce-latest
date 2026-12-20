# Design note: roles and permissions v1 (epic #544, issues #536 to #543)

Store roles for employees: the owner gives each employee a store role with exact permissions instead of today's
single fixed `staff` role. This note is the full technical design for epic #544; each phase (F0 to F6) is built in
its own PR against it.

| | |
|---|---|
| **Version** | 2.0 (20 Dec 2026). |
| **Status** | **Approved by the owner on 20 Dec 2026**, including the business assumptions BA-1 to BA-9 (§16.4). The owner asked for the phases to be built continuously, one PR per issue, each reviewed and merged by the owner. |
| **Audience** | Developers (implementation), QA (test plan), product owner (decision register). |
| **Code baseline** | `main` at commit `f882ddb4` (20 Dec 2026). |
| **Supersedes** | The permission table of `roles-and-permissions.md` §2 for employees once F5 ships; that note is updated in F6. |
| **Inputs** | An earlier Azerbaijani draft (v1), an engineering audit (blockers B1–B4, high findings Y1–Y5, open items O1–O10, A1–A6) and a process/UX audit, all kept outside the repo; their findings are resolved in §1 and §16. |

**Why this file is long.** It holds the route registry (Appendix A, 229 routes) and the DB function and policy maps
(Appendices B and C) that the F2–F4 PRs implement line by line, so the code and its review share one source.


- **[Code]** verified in the repository at `f882ddb4` (file and line, or `supabase/schema.snapshot.txt`).
- **[Decision]** a design decision recorded in the decision register (§16) with its rationale.
- **[Assumption]** a business call with no technical answer; the safest option was chosen and must be confirmed (§16.4).
- **[Hypothesis]** inferred from reading code; needs a test or a live check before it is relied on.
- New table, column, function, endpoint and error names are **new** unless marked [Code]. Every existing name in this document was read in the file that defines it.

---

## Table of contents

1. [Summary and what changed since v1](#s1)
2. [Scope and agreed design principles](#s2)
3. [Current state in code](#s3)
4. [Permission catalog (24 keys)](#s4)
5. [Role templates and Seller parity](#s5)
6. [Data model (DDL)](#s6)
7. [Permission-check functions](#s7)
8. [Write functions (RPCs) and the default-role trigger](#s8)
9. [Enforcement: API, inline branches, DB functions, RLS, UI](#s9)
10. [Approval flow for sensitive actions](#s10)
11. [Employee management rules and privilege escalation](#s11)
12. [Dependency: employee sign-in and invites](#s12)
13. [API contract](#s13)
14. [Migration and rollout plan](#s14)
15. [Test plan](#s15)
16. [Decision register (S1–S52)](#s16)
17. [Risks](#s17)
18. [Verified facts vs hypotheses; items the developer must confirm](#s18)
- [Appendix A — Route → permission registry (229 routes)](#appa)
- [Appendix B — DB functions with role branches (72)](#appb)
- [Appendix C — RLS policy changes](#appc)
- [Appendix D — Files referenced](#appd)

### Quick index: permissions
| Key | Kind | Requires | Section |
|---|---|---|---|
| `products.view` / `products.manage` | module | — / `products.view` | [§4.1](#s4-1) |
| `stock.view` / `stock.manage` | module | — / `stock.view` | [§4.1](#s4-1) |
| `counter.view` / `counter.manage` | module | — / `counter.view` | [§4.1](#s4-1) |
| `orders.view` / `orders.manage` | module | — / `orders.view` | [§4.1](#s4-1) |
| `money.view` / `money.manage` | module | — / `money.view` | [§4.1](#s4-1) |
| `coupons.view` / `coupons.manage` | module | — / `coupons.view` | [§4.1](#s4-1) |
| `storefront.view` / `storefront.manage` | module | — / `storefront.view` | [§4.1](#s4-1) |
| `employees.view` / `employees.manage` | module | — / `employees.view` | [§4.1](#s4-1) |
| `customers.view` | module (view only) | — | [§4.1](#s4-1) |
| `refunds.approve` | sensitive | `orders.view` | [§4.2](#s4-2) |
| `money.out` | sensitive | `money.view` | [§4.2](#s4-2) |
| `discounts.override` | sensitive | `counter.manage` | [§4.2](#s4-2) |
| `stock.adjust` | sensitive | `stock.manage` | [§4.2](#s4-2) |
| `orders.cancel` | sensitive | `orders.manage` | [§4.2](#s4-2) |
| `orders.delivery_fee` | sensitive | `orders.manage` | [§4.2](#s4-2) |
| `reviews.moderate` | sensitive | — | [§4.2](#s4-2) |

### Quick index: database objects
| Object | Kind | Status | Section |
|---|---|---|---|
| `permissions` | global table | new | [§6.2](#s6-2) |
| `role_templates`, `role_template_permissions` | global tables | new | [§6.2](#s6-2) |
| `store_roles`, `store_role_permissions` | tenant tables | new | [§6.3](#s6-3) |
| `users.store_role_id` | column + 2 constraints | new | [§6.4](#s6-4) |
| `staff_invites` | tenant table | new | [§6.5](#s6-5) |
| `has_permission`, `has_my_permission`, `get_team_access`, `require_permission` | functions | new | [§7](#s7) |
| `ensure_default_store_role`, `trg_users_store_role_sync` | function + trigger | new | [§8.2](#s8-2) |
| `create_store_role`, `save_store_role`, `delete_store_role`, `assign_store_role` | RPCs | new | [§8.1](#s8-1) |
| `set_user_role` | RPC | changed | [§8.3](#s8-3) |
| `money_role`, `cash_box_role` | helpers | replaced by `require_permission` | [§9.3](#s9-3) |
| `trg_guard_staff_price_update` / trigger `product_variants_guard_price` | trigger | dropped | [§9.3](#s9-3) |
| 36 role-named RLS policies | policies | replaced or dropped | [§9.4](#s9-4), [App. C](#appc) |

### Quick index: API endpoints
| Endpoint | Status | Section |
|---|---|---|
| `GET /admin/me` | new | [§13.1](#s13-1) |
| `GET /admin/permissions`, `GET /admin/role-templates` | new | [§13.2](#s13-2) |
| `GET/POST /admin/roles`, `PUT/DELETE /admin/roles/:id` | new | [§13.2](#s13-2) |
| `PUT /admin/users/:id/store-role` | new | [§13.3](#s13-3) |
| `PATCH /admin/users/:id` (name) | new | [§13.3](#s13-3) |
| `POST /admin/users/:id/resend-invite` | new | [§13.3](#s13-3) |
| `GET /admin/users`, `POST /admin/users`, `PATCH /admin/users/:id/role` | changed (backward compatible) | [§13.3](#s13-3) |
| All 229 team routes | guard changed | [App. A](#appa) |

### Quick index: decisions
| Range | Topic | Section |
|---|---|---|
| D1–D5 | Agreed design principles (D4 extended) | [§2.2](#s2-2) |
| S1–S13 | First PO round (catalog, templates, approvals) | [§16.1](#s16-1) |
| S14–S27 | Process/UX audit answers | [§16.2](#s16-2) |
| S28–S52 | Engineering audit resolutions (this version) | [§16.3](#s16-3) |
| BA-1…BA-9 | Business assumptions to confirm | [§16.4](#s16-4) |

---

<a id="s1"></a>
## 1. Summary and what changed since v1

The store owner gives employees permissions through **store roles**. A store role is a copy of a read-only **role template** that the owner can edit. A role is a set of **module permissions** (`view` / `manage` per module) plus a few **sensitive actions**. `admin` (owner) and `courier` stay system roles. `staff` stays as the technical value of `users.role` and now means "employee with a store role"; the store role is in `users.store_role_id`.

This version makes the spec buildable. It resolves the engineering audit as follows:

| Audit finding | Resolution | Where |
|---|---|---|
| **B1** "Seller" template ≠ today's `staff` (4 losses, 3 gains) | Every one of the 229 team routes is mapped to a permission (Appendix A). The new "Seller" template reproduces today's `staff` boundary **exactly at the API**: 0 losses, 0 gains, checked by script. Limited capabilities are "permission + business rule". Two catalog keys added (`reviews.moderate`, `customers.view`); v1 "products.view" removed from Seller. Two items the audit did not list are also handled: seller cash movements (kept) and the admin product list (not gained). | §4, §5, App. A |
| **B2** approval flow contradicts itself | One rule: the holder of the approving permission acts directly and approves pending requests of that type; the owner always can. A 5-row state table replaces §4.2/§4.3/§6.3 of v1. | §10 |
| **B3** sellers added mid-transition get no role | A `BEFORE INSERT OR UPDATE` trigger on `users` assigns the store's default role whenever `role = 'staff'` and `store_role_id IS NULL`; an invariant `CHECK ((role = 'staff') = (store_role_id IS NOT NULL))` follows. Covers every path, old API included. | §6.4, §8.2, §14 |
| **B4** RLS lets any employee read all orders/phones and write 5 tables | Client writes are closed on all catalog and stock tables; all 36 role-named policies are replaced by permission policies (`has_my_permission`) or dropped; a pgTAP test forbids role names in policies. | §9.4, App. C |
| **Y1** `has_permission(p_user,…)` open to `authenticated` | `has_my_permission(text)` is `SECURITY DEFINER`; `has_permission` is granted only to `service_role`, `store_api`. | §7 |
| **Y2** price trigger never runs on API writes | Trigger dropped after client writes are closed. DB permission checks live only in RPCs that take the actor as a parameter. | §9.3 |
| **Y3** two sources of truth | One registry (`ROUTE_PERMISSIONS`, `RPC_PERMISSIONS`, `COMMENT ON FUNCTION … 'perm:…'`) and CI checks; lint blocks new role-name checks. | §9.1, §15 |
| **Y4** `employees.manage` subset rule incomplete | Subset rule applies to the target's current and new role; couriers count as `{orders.manage, money.manage}`; row locks. | §11 |
| **Y5** role branches with no catalog key | All 72 DB functions and all 39 API inline branches are mapped. | §9.2, §9.3, App. B |
| O1–O10, A1–A6 | Decided individually (S38–S52). | §16.3 |

Counts corrected from v1 [Code]: 229 team-guarded routes (`requireAdmin` 84, `requireStaffOrAdmin` 95, `requireStaffOrAdmin`+`ownerOnly` 50); 72 DB functions name a user role; 36 permissive RLS policies name `staff`; 5 tables are writable by `staff` from the browser.

---

<a id="s2"></a>
## 2. Scope and agreed design principles

<a id="s2-1"></a>
### 2.1 Goal
The owner can delegate work to employees with precise, editable permissions. Ready-made role templates make the common cases one click. Modelled on Ateshgah's role/permission logic, simplified.

<a id="s2-2"></a>
### 2.2 Agreed design (from v1, still binding)
| # | Principle | Note in v2 |
|---|---|---|
| D1 | Role templates are **read-only**. The owner copies a template and edits the copy. | Unchanged. |
| D2 | Granularity is **module × {view, manage}** plus a few **sensitive actions**. No per-entity CRUD. | Unchanged; one view-only module (`customers`) and one module-less sensitive action (`reviews.moderate`) added (S30, S31). |
| D3 | `admin` (owner) and `courier` stay **system roles**; `staff` is replaced by store roles. The owner always has every permission and **can never be locked out**. | Unchanged. |
| D4 | Permissions are enforced in the **API** and hidden in the **UI**. Store isolation (restrictive RLS) is unchanged. One role per employee. | **Extended (S34):** permissions are also enforced in **RLS** for everything the browser can still read directly, and in **actor RPCs**. Store isolation is unchanged. |
| D5 | Employee sign-in is a **dependency** of this work. | Unchanged (§12). |

<a id="s2-3"></a>
### 2.3 Out of scope
- Platform super-admin (`requireSuperAdmin`, control plane); storefront customer rights (`requireUser`); the courier's own screen and routes (`requireCourier`, `routes/courier.ts`).
- Several roles per employee, per-user overrides, time-limited permissions, "seasonal" flag (S26).
- Business limits remain **rules, not permissions**: discount limit `counter_settings.discount_limit_pct`, debt limits, the 5 AZN cash-close tolerance, max delivery attempts. A permission decides whether a person is bound by a limit (§4.3).
- WhatsApp approval requests to the owner: described in `docs/design-notes/roles-and-permissions.md` §3 but **not implemented** [Code: no sender references `needs_owner`/`waiting_owner` in `lib/notifications/`]. Not added in v1 (BA-2).

---

<a id="s3"></a>
## 3. Current state in code

<a id="s3-1"></a>
### 3.1 Role model [Code]
- `public.users.role text NOT NULL DEFAULT 'customer'`, `CHECK (role = ANY (ARRAY['customer','staff','courier','admin']))`. Keys: `PRIMARY KEY (id)`, `UNIQUE (store_id, id)`, `UNIQUE (store_id, phone)`.
- Role changes only through `public.set_user_role(p_actor, p_user, p_role)` (`SECURITY INVOKER`, executable by `store_api`, `service_role`): `ST045` unknown role, `ST041` not found, `ST043` owner cannot be changed, `ST044` second owner (advisory lock `users.owner:<store>`), writes `audit_log` (`action 'change_user_role'`, `entity 'user'`, `changes {old_role,new_role}`).
- Triggers on `users` [Code]: `trg_users_role_immutable` (`enforce_role_immutability`), `trg_users_keep_one_admin`, `trg_users_zz_staff_plan_limit` (`BEFORE INSERT OR UPDATE OF role`; `staff`+`courier` ≤ `store_plan_limits.staff`, `ST152`), `trg_users_courier_left` (`AFTER UPDATE OF role`), `trg_users_store_api_guard`, `trg_users_guard_store_id`, `trg_users_updated_at`, `trg_users_refuse_truncate`.
- Browser access to `users`: policy `users_own_read` (`auth.uid() = id`) and column UPDATE grants only on `users.full_name`, `users.default_address`. A new column is therefore not writable from the browser.
- No role/permission tables exist today.

<a id="s3-2"></a>
### 3.2 API guards [Code]
| Guard | Behaviour | Routes |
|---|---|---|
| `requireAdmin` | Token → `users.role = 'admin'` in the request's store → `req.userRole = 'admin'`; 403 `{ error: "Forbidden" }` | 84 |
| `requireStaffOrAdmin` | `admin` or `staff`; 403 `{ error: "Forbidden: staff or admin required" }` | 95 |
| `requireStaffOrAdmin, ownerOnly` | then `userRole !== 'admin'` → 403 `{ error: "Forbidden: owner only" }` (incl. alias `owner` in `admin/bank.ts`) | 50 |
| `requireCourier`, `requireUser`, `requireSuperAdmin`, `requireServiceCredential` | out of scope | 5, 18, 37, 4 |

Every guard reads the role from the DB on every request; the JWT carries only `app_metadata.store_id`. A permission change therefore takes effect on the next request without a new sign-in.

Inline role branches inside handlers: 39 `req.userRole` comparisons plus the helpers `forRole` (`counter-sales.ts`, `courier-units.ts`), `hideFromSeller` (`cash-shared.ts`) and `itemsForRole` (`lib/inbox.ts`). Full list in §9.2.

<a id="s3-3"></a>
### 3.3 DB functions [Code]
72 functions name a user role (Appendix B). They fall into three groups:
1. **Permission checks on an actor parameter** (~50): `money_role(p_session_user, ARRAY[...])` → `ST170`; `cash_box_role(...)` → `ST120`; inline `u.role = 'admin'` checks (`approve_customer_return`, `reverse_goods_receipt`, `cancel_order`, `end_assembly_batch`…); role-based outcomes (`create_customer_return` → `'needs_owner'`, `record_courier_handover` → `'waiting_owner'`, `close_cash_box` → needs approval when a seller's difference > 5 AZN, `post_counter_sale` seller limits `ST083`, `ST093`, `discount_limit`, `below_cost`, `debt_limit`).
2. **Eligibility rules** (who can be a carrier, an assignee, a person in a cash movement): `assign_order_carrier`, `assign_order_courier`, `guard_order_courier`, `plan_assembly_batch` assignee, `close_cash_box` `p_taken_by`, `courier_cash_debts`. These describe *what a person is*, not *what they may do* → unchanged.
3. **System/infrastructure**: `is_admin`, `is_store_admin`, `ensure_an_admin_remains`, `trg_enforce_staff_plan_limit`, `trg_users_courier_left`, `handle_new_user`, `self_delivery_enabled`, `assert_row_in_store(s)`, `trg_guard_store_api_write` (these last two compare the **DB** role, not the user role) → unchanged.

Two triggers take the actor from the row, not from `auth.uid()`: `trg_reservation_box_price_check` (`NEW.created_by`) and `trg_counter_box_line_check` (sale's `cashier_id`) → they can keep a DB check. `trg_guard_staff_price_update` uses `auth.uid()`, which is `NULL` for API writes (service role) → it never fires for the API (Y2).

<a id="s3-4"></a>
### 3.4 RLS and browser access [Code]
- Restrictive `store_isolation` on every tenant table (`store_id = (SELECT public.current_store_id())`); new tables use `SELECT public.add_store_isolation('public.<t>')`. **Unchanged.**
- The API uses the service role (`getAdminSupabase`) and is not subject to RLS. RLS matters only for the browser's direct PostgREST calls.
- The admin SPA reads these tables directly [Code: `artifacts/store/src/lib/queries/*.ts`, `lib/hooks/useAdminRole.ts`]: `orders` (+ embedded `order_items`, `products`, `coupons`, `order_admin_notes`), `order_calls`, `order_transfers`, `order_marks` (view, `security_invoker`), `order_cancellations`, `order_address_changes`, `audit_log`, `banners`, `categories` (+`category_translations`, `product_categories`), `products` (+ translations, images, variants, barcodes, specs), `product_specs`, `users(role)`. The SPA writes nothing directly [Code: no `insert/update/upsert/delete` on a Supabase client in `artifacts/store/src`].
- 36 permissive policies name `staff` (Appendix C). Effective browser **writes** for `staff` (grant + policy) exist on 5 tables: `suppliers` (INSERT), `variant_barcodes` (INSERT, UPDATE), `product_option_types`, `product_option_values`, `variant_option_values` (ALL). `goods_receipts`, `goods_receipt_lines`, `stocktakes`, `stocktake_lines`, `reservations` still carry staff write policies, but their write grants were removed (TR-1/TR-2, `supabase/tests/client_writes_closed.test.sql`).
- Owner-only browser writes exist on `categories`, `category_translations`, `product_categories`, `product_images`, `product_specs`, `product_translations`, `product_variants`, `products`, `store_settings`, `suppliers`, `variant_barcodes` (policies with `is_admin()` or role `admin`, grants to `authenticated`/`anon`).

<a id="s3-5"></a>
### 3.5 UI [Code]
- `useAdminSession.ts` routes `admin`/`staff` to the panel, `courier` to `AdminCourierScreen`, others to `AdminNotStaffScreen`.
- `modules.ts` (NAV-1): modules `today, till, orders, products, stock, money, customers, storefront, settings`; tabs flagged `adminOnly`. `canSee(role, item)` → owner sees all; others see `!adminOnly && isStaffAllowedAdminPath(href)` (`nav.ts`).
- Sellers' visible surface today: inventory, counter, reservations, courier units, cash (not history), stocktakes, gift boxes, returns, notifications, orders. The API also allows sellers receipts, suppliers, categories, reviews and variant edits, but no seller screen reaches them (they are latent rights). See S31.

<a id="s3-6"></a>
### 3.6 Employee add flow [Code: `routes/admin/users.ts`]
`POST /admin/users` (`requireAdmin`), body `CreateStaffUserBody = { phone, full_name?, role: 'staff'|'courier' }`: normalise phone → quota `checkQuota(storeId, "staff_seats")` → existing customer is promoted (`promoted: true`) via `set_user_role`, existing team member → 409 `already_staff` → otherwise password-less Auth user `<digits>.<store_id>@phoneauth.internal`, `users` row, `set_user_role`. No invite message is sent. `PATCH /admin/users/:id/role` `{ role: 'customer'|'staff'|'courier' }`: `cannot_demote_self`, `cannot_demote_admin`, `last_admin`, `store_has_owner`; demotion to `customer` calls `revokeSessions`. `GET /admin/users?role=team|customer|staff|courier|admin&q=&page=`.

---

<a id="s4"></a>
## 4. Permission catalog (24 keys) [Decision S29–S31, S41]

`requires` is a single parent and is enforced as a closed set (§8.1). A `manage` key always requires the same module's `view`.

<a id="s4-1"></a>
### 4.1 Module permissions (17)
| Key | Grants (screens / route groups; exact list in Appendix A) |
|---|---|
| `products.view` | Product list `GET /admin/products`, product images, brands, bundles list, barcode lookup. No cost. |
| `products.manage` | Create/edit/delete products, import, duplicate, bulk, images, brands, bundles, gift-box definitions, barcode generation and labels, **list price**, default variant, category delete, all category and variant edits. |
| `stock.view` | Inventory, availability, low/dead stock, variant movements, variants of a product, gift boxes and batches, receipts and stocktakes (lists, detail), suppliers, barcode scan. No cost. |
| `stock.manage` | Enter and post goods receipts (lines, edit, delete drafts), count in stocktakes (own lines), confirm prepared boxes, record a part damaged, create/edit suppliers, **create/edit/reorder categories, add variants and edit a variant's non-price fields** (catalog upkeep while receiving goods; S31). |
| `counter.view` | Till screen, lookup, own sales, till customers and debts, cash box state (blind), courier cash list (without balances), counter settings (read). |
| `counter.manage` | Ring up sales (cash/card/kartdan karta/debt within limits), take debt repayments, add till customers, withdraw a sale, open/count/close the cash box, **record cash movements** (top-up, owner take-out, deposit refund) and **today's cash expenses** (business rule §4.3), accept courier cash (pending), create/fulfil reservations and take deposits, create returns and exchanges. |
| `orders.view` | All orders, order details (calls, transfers, address changes, history), reservations, returns, courier units, couriers, self-delivery state, aged holds, preparing step, delivery methods. |
| `orders.manage` | Confirm by phone, log calls, record transfers, edit before courier, assign courier/carrier, self-deliver, hand off to Bolt/Wolt/post, delivery attempts, redeliver (within the limit), manual orders, address change before dispatch, move a courier's **ready** orders, receive courier units, create reservations and returns, status moves along delivery. |
| `money.view` | Money page, dashboard, reports, margins, losses, cash history and closes, courier handovers list, flagged sales, **cost and margin fields everywhere**, all cashiers' sales. |
| `money.manage` | Mark card money received (payouts), bank start/movements/checks, cash box start, **approve a cash close over tolerance**, **confirm/reopen courier handovers**, mark courier units not returned. |
| `coupons.view` / `coupons.manage` | Coupons list / create, edit, delete. |
| `storefront.view` / `storefront.manage` | Banners and pages list / create, edit, delete, translations; delete reviews (with `reviews.moderate`). |
| `employees.view` | Team list, roles and their permissions (read-only). |
| `employees.manage` | Add/remove employees, assign an existing role, rename an employee, resend invites — within §11. |
| `customers.view` | Online customer list (`GET /admin/users?role=customer`) with phones. |

<a id="s4-2"></a>
### 4.2 Sensitive actions (7)
| Key | Requires | Grants |
|---|---|---|
| `refunds.approve` | `orders.view` | Approve/reject returns; post own returns directly; void a counter sale; release an expired reservation (refund or keep deposit); see the aged reservations list; see everyone's returns. |
| `money.out` | `money.view` | Expenses of any date and source; reverse expenses, cash movements, bank movements and payouts, debt entries; write off customer and courier debt; waive courier units; void an order transfer. |
| `discounts.override` | `counter.manage` | Sell without seller limits (above list price beyond the setting, discount over the limit, below cost, debt over limit/overdue/cap, 0.00 AZN line where the store allows it); approve pending counter sales (`post-pending`); agree a reservation price below list. |
| `stock.adjust` | `stock.manage` | Post/resolve/delete stocktakes, opening count, cancel a goods receipt, stock adjustment and write-off, quick stock set, delete suppliers, plan/close/cancel box batches, break boxes, see reorder suggestions, see everyone's stocktakes and lines. |
| `orders.cancel` | `orders.manage` | **Order overrides**: cancel an order (also on its way), cancel a failed order and record fault, move a courier's orders that are on their way, change the address after dispatch, redeliver beyond the attempt limit, set non-delivery statuses (`pending`, `cancelled`). |
| `orders.delivery_fee` | `orders.manage` | Change an order's delivery fee (`delivery_fee_azn`, also via `set_order_status_with_fee`, `set_order_delivery_fee`). In no template (S13). |
| `reviews.moderate` | — | Review list and approve/hide (`GET/PATCH /admin/comments`). |

<a id="s4-3"></a>
### 4.3 Limited capabilities: permission + business rule [Decision S41]
Today a seller can do some things only "within a limit". These stay **one permission + one rule**; the stronger permission lifts the rule. No extra keys.

| Capability | Base permission | Rule without the stronger key | Stronger key that lifts it |
|---|---|---|---|
| Record an expense | `counter.manage` | only `paid_from = 'cash'` and `spent_on = today` (`record_expense`, `ST170`) | `money.out` |
| Cash box view | `counter.view` | blind count: totals and period hidden (`hideFromSeller`) | `money.view` |
| Close the cash box | `counter.manage` | difference > 5 AZN → close waits for approval | `money.manage` |
| Accept courier cash | `counter.manage` | handover saved as `waiting_owner` | `money.manage` |
| Create a return | `orders.manage` or `counter.manage` | return saved as `needs_owner`; only own returns visible/exchangeable | `refunds.approve` |
| Counter sale | `counter.manage` | `ST083` above-list cap, `ST093` no 0.00 line, discount/below-cost/debt reasons → `needs_owner` | `discounts.override` |
| Reservation price | `orders.manage` or `counter.manage` | not below list price (`trg_reservation_box_price_check`) | `discounts.override` |
| Order status | `orders.manage` | only `phone_verified, preparing, ready_for_dispatch, shipped, delivered, refused_at_delivery` (`SELLER_STATUSES`); `shipped`→cancel refused (`DL044`) | `orders.cancel` |
| Order address | `orders.manage` | not after dispatch (`OR015`) | `orders.cancel` |
| Redeliver | `orders.manage` | not beyond `delivery_max_attempts` | `orders.cancel` |
| Move courier orders | `orders.manage` | only orders not yet on their way (`DL044`) | `orders.cancel` |
| Counter sales list | `counter.view` | own sales only (`cashier_id`), owner-only fields stripped (`forRole`) | `money.view` |
| Stocktakes | `stock.manage` | own stocktakes and own lines only; no opening count | `stock.adjust` |
| Variant edit | `stock.manage` | not price, not `is_default`, not cost | `products.manage` (price, default), `products.manage`+`money.view` (cost) |

<a id="s4-4"></a>
### 4.4 Owner-only (not delegable in v1) [Decision S3, S47, S48]
These keep `requireAdmin` semantics (`owner_only`):
- Store settings, site settings, logo/favicon, domain, WhatsApp settings and notification retries, plan/usage/trial, onboarding, platform notifications.
- Counter settings (`PUT /admin/counter/settings`), delivery methods (write), bank commission (`PUT /admin/bank/settings`), one customer's debt limit (`PATCH /admin/counter/customers/:id/limit`) [Assumption BA-4].
- Creating, editing and deleting roles (S3); resetting an employee's password (`POST /admin/users/:id/reset-password`).
- Audit log, store export, order export (`GET /admin/orders/export`), owner's private order notes (`PATCH /admin/orders/:id/notes`, `order_admin_notes`), an order's notification log (`GET /admin/orders/:id/notifications`) [Assumption BA-5].
- The owner's activity feed in the inbox (events), §10.3.

---

<a id="s5"></a>
## 5. Role templates and Seller parity

<a id="s5-1"></a>
### 5.1 Templates [Decision S31, S50]
✓ = in the template. Every template is closed under `requires` (checked by a pgTAP test, §15).

| Permission | Seller `seller` | Cashier `cashier` | Order desk `order_desk` | Stockkeeper `stockkeeper` | Marketer `marketer` | Accountant `accountant` | Manager `manager` |
|---|---|---|---|---|---|---|---|
| `products.view` | | | ✓ | ✓ | ✓ | | ✓ |
| `products.manage` | | | | | | | ✓ |
| `stock.view` | ✓ | ✓ | ✓ | ✓ | | | ✓ |
| `stock.manage` | ✓ | | | ✓ | | | ✓ |
| `counter.view` | ✓ | ✓ | | | | ✓ | ✓ |
| `counter.manage` | ✓ | ✓ | | | | | ✓ |
| `orders.view` | ✓ | | ✓ | | | ✓ | ✓ |
| `orders.manage` | ✓ | | ✓ | | | | ✓ |
| `money.view` | | | | | | ✓ | ✓ |
| `money.manage` | | | | | | ✓ | ✓ |
| `coupons.view` | | | | | ✓ | | ✓ |
| `coupons.manage` | | | | | ✓ | | ✓ |
| `storefront.view` | | | | | ✓ | | ✓ |
| `storefront.manage` | | | | | ✓ | | ✓ |
| `employees.view` | | | | | | | ✓ |
| `employees.manage` | | | | | | | |
| `customers.view` | | | | | | | ✓ |
| `refunds.approve` | | | | | | | ✓ |
| `money.out` | | | | | | ✓ | |
| `discounts.override` | | | | | | | ✓ |
| `stock.adjust` | | | | ✓ | | | ✓ |
| `orders.cancel` | | | | | | | ✓ |
| `orders.delivery_fee` | | | | | | | |
| `reviews.moderate` | ✓ | | | | ✓ | | ✓ |
| **Count** | 7 | 3 | 4 | 4 | 6 | 5 | 21 |

- `employees.manage` and `orders.delivery_fee` are in no template: the owner grants them deliberately (S13).
- Manager excludes `money.out` (cash leaving the business) by default.
- Template display names (i18n `label_key`): Satıcı, Kassir, Sifariş operatoru, Anbardar, Marketoloq, Mühasib, Menecer.

<a id="s5-2"></a>
### 5.2 Seller parity with today's `staff` (resolves B1) [Decision S31]
**Rule.** The baseline is the server-enforced boundary of today's `staff`. After migration a Seller gets the same HTTP status on every one of the 229 team routes, and the same RPC/RLS outcome, as `staff` does today.

**Proof.** Appendix A was produced from the code with a script (route × guard), and each route was assigned a permission expression. Evaluated against the Seller set `{stock.view, stock.manage, counter.view, counter.manage, orders.view, orders.manage, reviews.moderate}`:
- all 95 `requireStaffOrAdmin` routes → allowed (0 losses);
- all 84 `requireAdmin` and 50 `ownerOnly` routes → refused (0 gains).

Every inline branch that limits `staff` today maps to a key the Seller lacks (§4.3, §9.2), so the limits stay.

**How each audit item is resolved.**

| Audit B1 row | v1 mapping | v2 mapping | Seller result |
|---|---|---|---|
| `POST /admin/expenses` (cash, today) | `money.out` → lost | `counter.manage` + rule; `money.out` lifts it | kept |
| Categories create/edit/reorder | `products.manage` → lost | `products.manage` **or** `stock.manage` | kept |
| `POST /admin/products/:id/variants`, `PATCH /admin/variants/:id` (non-price) | `products.manage` → lost | `products.manage` **or** `stock.manage`; price/default need `products.manage` | kept |
| `GET/PATCH /admin/comments` | `storefront.*` → lost | `reviews.moderate` (new key, in Seller) | kept |
| `GET /admin/users` customers | `orders.view` → gained | `customers.view` (new key, not in Seller) | not gained |
| `GET /admin/inventory/signals/reorder` | `stock.view` → gained | `stock.adjust` | not gained |
| `DELETE /admin/suppliers/:id` | `stock.manage` → gained | `stock.adjust` | not gained |
| Not in the audit: `POST /admin/cash/movements` (top-up, owner take-out, deposit refund) | `money.out` → lost | `counter.manage` | kept |
| Not in the audit: product list `GET /admin/products` | v1 Seller had `products.view` → gained | Seller has no `products.view`; variants/gift boxes reads moved to `stock.view` | not gained |

**Documented differences (UI only; no server difference).**
1. Screens follow permissions. Sellers will now **see** screens for rights the server already gives them but today's menu hides: Receipts, Suppliers, Categories, Reviews. This matches `docs/design-notes/roles-and-permissions.md` §2 (seller ✓ for goods receipts, categories, reviews). [Assumption BA-1: owner confirms; otherwise the owner removes `reviews.moderate` or `stock.manage` from their Seller copy.]
2. Inbox badges follow permissions (§10.3): Sellers newly see the `orders_pending` and `reviews_pending` counts (data they can already list).
3. Error bodies change from `"Forbidden: …"` strings to `{ error: "missing_permission" }` / `{ error: "owner_only" }` (S38). The SPA handles 403 generically [Code: `cash-api.ts:122`, `counterSaleError.ts:22`].

T2 (§15) asserts "same status code" for every route and lists exactly these three differences as allowed.

---

<a id="s6"></a>
## 6. Data model (DDL)

<a id="s6-1"></a>
### 6.1 Overview
```
permissions (global)  ◄── role_template_permissions ──►  role_templates (global, read-only, D1)
     ▲                                                          ▲
     │                                                          │ source_template_key (label only, ON DELETE SET NULL)
store_role_permissions (tenant) ──(store_id, role_id)──►  store_roles (tenant; one is_default per store)
                                                                ▲
users.store_role_id ──(store_id, store_role_id), ON DELETE RESTRICT─┘
   invariant: (users.role = 'staff') = (users.store_role_id IS NOT NULL)
staff_invites (tenant) ──(store_id, user_id)──► users
```
- Templates are global tables, not tenant rows with `store_id IS NULL`, because every tenant table is `store_id NOT NULL` with restrictive `store_isolation` [Code].
- A store role is a **copy**: creating one copies the template's (or another role's) keys. Later template changes never touch copies (S12).
- Assignment is a column (`users.store_role_id`), so "one role per employee" (D4) is enforced by the schema.
- All DDL follows the existing pattern in `supabase/migrations/20261219150000_customer_addresses.sql` [Code]: `store_id … DEFAULT public.default_store_id()`, composite FK on `(store_id, id)`, `add_store_isolation`, `trg_guard_store_id_immutable`, `trg_guard_store_api_write`, `set_updated_at`, `SET search_path TO ''`. Error codes use a new prefix `RB` (no `RB` codes exist today [Code]); each is added to the code → HTTP map in `artifacts/api-server/src/lib/db-error.ts` [Code: map exists].

<a id="s6-2"></a>
### 6.2 Global catalog tables (migration R1)
```sql
CREATE TABLE public.permissions (
  key        text PRIMARY KEY CHECK (key ~ '^[a-z_]+\.[a-z_]+$'),
  module     text NOT NULL,                         -- 'products','stock','counter','orders','money','coupons',
                                                    -- 'storefront','employees','customers','reviews'
  kind       text NOT NULL CHECK (kind IN ('view','manage','sensitive')),
  requires   text REFERENCES public.permissions(key), -- single parent (A4); NULL = none
  sort_order integer NOT NULL,
  label_key  text NOT NULL                          -- i18n key for the UI
);
CREATE TABLE public.role_templates (
  key             text PRIMARY KEY CHECK (key ~ '^[a-z_]+$'),
  sort_order      integer NOT NULL,
  label_key       text NOT NULL,
  description_key text
);
CREATE TABLE public.role_template_permissions (
  template_key   text NOT NULL REFERENCES public.role_templates(key) ON DELETE CASCADE,
  permission_key text NOT NULL REFERENCES public.permissions(key) ON DELETE RESTRICT,
  PRIMARY KEY (template_key, permission_key)
);
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_template_permissions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Permissions: read" ON public.permissions FOR SELECT TO authenticated, store_api USING (true);
CREATE POLICY "RoleTemplates: read" ON public.role_templates FOR SELECT TO authenticated, store_api USING (true);
CREATE POLICY "RoleTemplatePermissions: read" ON public.role_template_permissions FOR SELECT TO authenticated, store_api USING (true);
REVOKE ALL ON public.permissions, public.role_templates, public.role_template_permissions FROM anon, authenticated, store_api;
GRANT SELECT ON public.permissions, public.role_templates, public.role_template_permissions TO authenticated, store_api;
-- No INSERT/UPDATE/DELETE grant to anyone but the migration owner: templates change only by migration (D1).
```
Seed (same migration): the 24 rows of §4 (with `requires` from §4.1/§4.2, inserted parents first), the 7 templates and their rows from §5.1.

**Renaming a key later (A2):** add the new key → `UPDATE store_role_permissions` and `role_template_permissions` to the new key → delete the old key, in one migration; then update `PERMISSIONS` in TypeScript. `RESTRICT` on the FKs makes a forgotten row fail loudly.

<a id="s6-3"></a>
### 6.3 Tenant tables: store roles (migration R1) [Decision S33]
```sql
CREATE TABLE public.store_roles (
  id                  uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  store_id            uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  name                text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  description         text CHECK (description IS NULL OR char_length(description) <= 300),
  source_template_key text REFERENCES public.role_templates(key) ON DELETE SET NULL,   -- "copied from" label (S12, S16)
  is_default          boolean NOT NULL DEFAULT false,      -- role given to a staff member with no role (S32)
  created_by          uuid,       -- deliberately no FK to users: users.store_role_id → store_roles would form a cycle (O8)
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT store_roles_store_id_id_key UNIQUE (store_id, id)
);
CREATE UNIQUE INDEX store_roles_name_key   ON public.store_roles (store_id, lower(btrim(name)));   -- U7
CREATE UNIQUE INDEX store_roles_one_default ON public.store_roles (store_id) WHERE is_default;

CREATE TABLE public.store_role_permissions (
  store_id       uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  role_id        uuid NOT NULL,
  permission_key text NOT NULL REFERENCES public.permissions(key) ON DELETE RESTRICT,
  PRIMARY KEY (role_id, permission_key),
  CONSTRAINT store_role_permissions_role_fkey FOREIGN KEY (store_id, role_id)
    REFERENCES public.store_roles(store_id, id) ON DELETE CASCADE
);
CREATE INDEX store_role_permissions_store_role_idx ON public.store_role_permissions (store_id, role_id);

SELECT public.add_store_isolation('public.store_roles');
SELECT public.add_store_isolation('public.store_role_permissions');
-- Writes only through the definer RPCs of §8:
REVOKE INSERT, UPDATE, DELETE ON public.store_roles, public.store_role_permissions FROM anon, authenticated, store_api;

CREATE TRIGGER trg_store_roles_guard_store_id BEFORE UPDATE ON public.store_roles
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_store_roles_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.store_roles
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();
CREATE TRIGGER trg_store_roles_updated_at BEFORE UPDATE ON public.store_roles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_store_role_permissions_guard_store_id BEFORE UPDATE ON public.store_role_permissions
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_id_immutable();
CREATE TRIGGER trg_store_role_permissions_store_api_guard BEFORE INSERT OR DELETE OR UPDATE ON public.store_role_permissions
  FOR EACH ROW EXECUTE FUNCTION public.trg_guard_store_api_write();

-- Browser reads (the UI uses GET /admin/me and /admin/roles; these policies are defence in depth):
CREATE POLICY "StoreRoles: team read" ON public.store_roles FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('employees.view'))
         OR id = (SELECT u.store_role_id FROM public.users u WHERE u.id = (SELECT auth.uid())));
CREATE POLICY "StoreRolePermissions: team read" ON public.store_role_permissions FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('employees.view'))
         OR role_id = (SELECT u.store_role_id FROM public.users u WHERE u.id = (SELECT auth.uid())));
GRANT SELECT ON public.store_roles, public.store_role_permissions TO authenticated;
```
- **Hard delete** (S33, replaces v1 soft delete / S15 technique): deleting a role removes its rows; the name and permission set at deletion time are kept in `audit_log.changes`. No `archived_at`, no partial indexes, no filter in every query. `users → store_roles ON DELETE RESTRICT` enforces "a role with members cannot be deleted" (S15) in the schema.
- The policies above call `has_my_permission`, which reads `store_role_permissions` as its owner (definer, RLS not forced on these tables [Code: `rls=true forced=false`]). This avoids policy recursion (O9). A test protects it (§15).

<a id="s6-4"></a>
### 6.4 Assignment column and invariant (migration R1) [Decision S32]
```sql
ALTER TABLE public.users ADD COLUMN store_role_id uuid;
ALTER TABLE public.users ADD CONSTRAINT users_store_role_fkey
  FOREIGN KEY (store_id, store_role_id) REFERENCES public.store_roles(store_id, id) ON DELETE RESTRICT;
CREATE INDEX users_store_role_idx ON public.users (store_id, store_role_id) WHERE store_role_id IS NOT NULL;
CREATE INDEX users_team_idx ON public.users (store_id, role) WHERE role IN ('admin','staff','courier');   -- O5

-- Trigger of §8.2 is created here, then the backfill runs, then:
ALTER TABLE public.users ADD CONSTRAINT users_store_role_matches_role
  CHECK ((role = 'staff') = (store_role_id IS NOT NULL)) NOT VALID;
ALTER TABLE public.users VALIDATE CONSTRAINT users_store_role_matches_role;
```
- One constraint covers both directions: a `staff` row always has a role; any other role never has one (this replaces v1 `chk_users_store_role_only_staff`).
- The browser cannot write `store_role_id`: `authenticated` has column UPDATE only on `full_name`, `default_address` [Code].

<a id="s6-5"></a>
### 6.5 Invite tracking (migration R1) [Decision S36]
```sql
CREATE TABLE public.staff_invites (
  store_id     uuid NOT NULL DEFAULT public.default_store_id() REFERENCES public.stores(id),
  user_id      uuid NOT NULL,
  last_sent_at timestamptz,
  last_status  text NOT NULL CHECK (last_status IN ('sent','failed')),
  last_error   text CHECK (last_error IS NULL OR char_length(last_error) <= 200),  -- e.g. 'messaging_unavailable'
  sent_on      date NOT NULL,                       -- Asia/Baku business date of the last send
  sent_count   integer NOT NULL DEFAULT 0 CHECK (sent_count >= 0),   -- sends on sent_on (daily cap 5, S14)
  PRIMARY KEY (store_id, user_id),
  CONSTRAINT staff_invites_user_fkey FOREIGN KEY (store_id, user_id)
    REFERENCES public.users(store_id, id) ON DELETE CASCADE
);
SELECT public.add_store_isolation('public.staff_invites');
REVOKE ALL ON public.staff_invites FROM anon, authenticated;   -- API only (service role)
-- + trg_guard_store_id_immutable, trg_guard_store_api_write as in §6.3
CREATE INDEX auth_events_user_recent_idx ON public.auth_events (store_id, user_id, created_at DESC);  -- S37, O2
```
- `has_password`: existence of a `user_passwords` row [Code: `user_passwords(user_id, store_id, password_hash…)`].
- `last_sign_in_at`: `max(auth_events.created_at)` where `event IN ('otp_login','password_login_ok','password_set')` [Code: event names in `lib/auth-security.ts`].

<a id="s6-6"></a>
### 6.6 Registries to update in the same PR [Code]
| File | Change |
|---|---|
| `artifacts/api-server/src/lib/store-scope.ts` → `STORE_SCOPED_TABLES` | add `store_roles`, `store_role_permissions`, `staff_invites` (`storeDb` refuses unlisted tables). Global `permissions`/`role_templates` are **not** added; they are read through `get_team_access` (§7). |
| `artifacts/api-server/src/lib/store-rpc.ts` → `STORE_AWARE` | add every new RPC of §7–§8 and the new signature of `set_user_role`. |
| `lib/platform/store-export-tables.ts` | export `store_roles` **before** `users`, then `store_role_permissions`, `staff_invites`. |
| `lib/platform/purge-store.ts` (`purge_store_data`) | finds `store_id` tables and orders by FK automatically [Code]; works because there is no FK cycle (O8). Add a test (§15). |
| `artifacts/supabase-types`, `supabase/schema.snapshot.txt` | regenerate (`pnpm db:rebuild`). |

---

<a id="s7"></a>
## 7. Permission-check functions (migration R1) [Decision S43, resolves Y1, O10]

```sql
-- TRUE when p_user is the owner of the current store, or a staff member whose store role holds the key.
-- Couriers and customers: always FALSE. Unknown key: FALSE.
CREATE FUNCTION public.has_permission(p_user uuid, p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = p_user
      AND u.store_id = public.default_store_id()           -- same store rule as money_role [Code]
      AND (u.role = 'admin'
           OR (u.role = 'staff' AND EXISTS (
                 SELECT 1 FROM public.store_role_permissions rp
                 WHERE rp.store_id = u.store_id
                   AND rp.role_id  = u.store_role_id
                   AND rp.permission_key = p_permission))))
$$;

-- Browser/RLS form: no user parameter, so it can only ask about the caller.
CREATE FUNCTION public.has_my_permission(p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT public.has_permission((SELECT auth.uid()), p_permission)
$$;

-- One round trip for the API middleware.
CREATE FUNCTION public.get_team_access(p_user uuid)
RETURNS TABLE (role text, store_role_id uuid, store_role_name text, permissions text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT u.role, u.store_role_id, r.name,
         CASE WHEN u.role = 'admin' THEN (SELECT array_agg(p.key ORDER BY p.sort_order) FROM public.permissions p)
              WHEN u.role = 'staff' THEN COALESCE((SELECT array_agg(rp.permission_key ORDER BY rp.permission_key)
                                                   FROM public.store_role_permissions rp
                                                   WHERE rp.store_id = u.store_id AND rp.role_id = u.store_role_id), '{}')
              ELSE '{}'::text[] END
  FROM public.users u
  LEFT JOIN public.store_roles r ON r.store_id = u.store_id AND r.id = u.store_role_id
  WHERE u.id = p_user AND u.store_id = public.default_store_id()
$$;

-- For actor RPCs: raises instead of returning FALSE. Returns the actor's users.role.
CREATE FUNCTION public.require_permission(p_actor uuid, p_permissions text[])   -- any-of
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_role text;
BEGIN
  SELECT u.role INTO v_role FROM public.users u
  WHERE u.id = p_actor AND u.store_id = public.default_store_id();
  IF v_role IS NULL OR NOT EXISTS (
       SELECT 1 FROM unnest(p_permissions) k WHERE public.has_permission(p_actor, k)) THEN
    RAISE EXCEPTION 'Missing permission: %', array_to_string(p_permissions, ' | ') USING ERRCODE = 'RB001';
  END IF;
  RETURN v_role;
END $$;

REVOKE ALL ON FUNCTION public.has_permission(uuid, text), public.get_team_access(uuid),
                       public.require_permission(uuid, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_permission(uuid, text), public.get_team_access(uuid),
                          public.require_permission(uuid, text[]) TO service_role, store_api;
REVOKE ALL ON FUNCTION public.has_my_permission(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_my_permission(text) TO authenticated, store_api;
COMMENT ON FUNCTION public.has_permission(uuid, text) IS 'rbac:core';
```
- **Y1 fixed:** a signed-in user (customer included) can no longer probe other users' permissions; the browser can only ask about itself. This follows the repo's hardening rule: functions taking a user id are `service_role`/`store_api` only [Code: grants of `approve_customer_return`, `record_expense`, `set_user_role`, `cash_box_state`].
- In RLS always write `(SELECT public.has_my_permission('…'))` so Postgres evaluates it once per statement (initplan), like `current_store_id()` in `20261208100000_rls_store_id_initplan.sql` [Code].
- `RB001` maps to HTTP 403 `{ "error": "missing_permission" }` in `db-error.ts`. `ST170` and `ST120` stay mapped for any function not yet migrated.
- No caching (performance §15.6, S49): one extra indexed lookup per request.

---

<a id="s8"></a>
## 8. Write functions (RPCs) and the default-role trigger

All are `plpgsql`, `SECURITY DEFINER`, `SET search_path TO ''`, call `assert_row_in_store` for every id they receive, write one `audit_log` row (`entity 'store_role'` or `'user'`), are granted only to `service_role, store_api`, carry `COMMENT ON FUNCTION … IS 'perm:<expr>'` (§9.1), and are added to `STORE_AWARE`.

<a id="s8-1"></a>
### 8.1 Role management RPCs (migration R1)
| Function | Who | Behaviour | Errors |
|---|---|---|---|
| `create_store_role(p_actor uuid, p_name text, p_description text, p_template_key text, p_source_role_id uuid) RETURNS uuid` | owner only (`users.role = 'admin'`, S3) | Exactly one of `p_template_key` / `p_source_role_id` (S16). Takes `pg_advisory_xact_lock(hashtext('store_roles.count:'||store))`, refuses when the store already has 20 roles (S27). Copies the keys. `source_template_key` = the template, or the source role's own label (S16). Audit `create_store_role` `{name, source, permissions}`. | `RB010 role_limit_reached` (409), `RB011 role_name_taken` (409, from the unique index), `RB016 invalid_source` (400) |
| `save_store_role(p_actor uuid, p_role_id uuid, p_name text, p_description text, p_permissions text[]) RETURNS jsonb` | owner only | Locks the role `FOR UPDATE`. Validates every key exists, and that the set is **closed** under `requires` (each key's parent is in the set). Does **not** auto-add parents (O4): the UI closes the set; the server rejects an open set. Replaces the rows atomically. Returns `{added[], removed[], member_count}`. Audit `update_store_role` `{old_name,new_name,added,removed,member_count}`. | `RB012 unknown_permission` (422), `RB013 invalid_permission_set` (422, body lists missing parents), `RB011` |
| `delete_store_role(p_actor uuid, p_role_id uuid) RETURNS void` | owner only | Locks the role `FOR UPDATE`. Refuses the default role and a role with members. Deletes. Audit `delete_store_role` `{name, permissions}` (snapshot, S33). | `RB014 role_is_default` (409), `RB015 role_in_use` (409; API adds `members: [{id, full_name}]`, S15) |
| `assign_store_role(p_actor uuid, p_user uuid, p_role_id uuid) RETURNS uuid` (old role id) | owner or `employees.manage` within §11 | Locks target user `FOR UPDATE`, both roles `FOR SHARE`. Target must be `staff`. Does not end sessions (§9.6). Audit `assign_store_role` `{old_role_id, old_role_name, new_role_id, new_role_name}`. | `RB020 target_not_staff` (409), §11 errors |
| `change_team_member(p_actor uuid, p_user uuid, p_role text, p_store_role_id uuid) RETURNS text` | owner or `employees.manage` within §11 | Team wrapper around `set_user_role` for `PATCH /admin/users/:id/role` and `POST /admin/users`: checks §11, S18 (courier open work), S19 (open till), then calls `set_user_role`. | §11 errors, `RB030 courier_has_open_work`, `RB031 till_open` |

<a id="s8-2"></a>
### 8.2 Default role in the database (resolves B3) [Decision S32]
```sql
CREATE FUNCTION public.ensure_default_store_role(p_store uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_id uuid; v_name text := 'Satıcı'; v_n int := 1;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('store_roles.default:' || p_store::text));
  SELECT r.id INTO v_id FROM public.store_roles r WHERE r.store_id = p_store AND r.is_default;
  IF FOUND THEN RETURN v_id; END IF;
  WHILE EXISTS (SELECT 1 FROM public.store_roles r
                WHERE r.store_id = p_store AND lower(btrim(r.name)) = lower(v_name)) LOOP
    v_n := v_n + 1; v_name := 'Satıcı (' || v_n || ')';
  END LOOP;
  INSERT INTO public.store_roles (store_id, name, source_template_key, is_default)
  VALUES (p_store, v_name, 'seller', true) RETURNING id INTO v_id;
  INSERT INTO public.store_role_permissions (store_id, role_id, permission_key)
  SELECT p_store, v_id, t.permission_key FROM public.role_template_permissions t WHERE t.template_key = 'seller';
  INSERT INTO public.audit_log (store_id, actor_id, action, entity, entity_id, changes)
  VALUES (p_store, NULL, 'create_store_role', 'store_role', v_id,
          jsonb_build_object('name', v_name, 'source', 'default', 'template', 'seller'));
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.ensure_default_store_role(uuid) FROM PUBLIC, anon, authenticated, store_api;

CREATE FUNCTION public.trg_users_store_role_sync()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NEW.role = 'staff' THEN
    IF NEW.store_role_id IS NULL THEN
      NEW.store_role_id := public.ensure_default_store_role(NEW.store_id);
    END IF;
  ELSE
    NEW.store_role_id := NULL;          -- leaving staff (→ customer/courier) clears the role
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_users_store_role_sync BEFORE INSERT OR UPDATE OF role, store_role_id ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.trg_users_store_role_sync();
```
- **Why this closes B3:** every path that makes someone `staff` (`POST /admin/users` create or promote, `PATCH /admin/users/:id/role` courier→staff, any future path, the **old** API during rollout) writes `users.role`, and the trigger fills the role in the same row write. There is no window between backfill and API deploy because the trigger exists from the first migration (§14).
- Backfill is the trigger itself: `UPDATE public.users SET store_role_id = NULL WHERE role = 'staff' AND store_role_id IS NULL;` fires it for every existing seller (idempotent).
- The default role is the store's "Satıcı" and cannot be deleted (`RB014`). The owner may edit its permissions; new sellers added without an explicit role then get the edited set. Changing which role is default is not in v1 (S32).
- `trg_users_zz_staff_plan_limit` still fires after this trigger (alphabetical order of BEFORE triggers) [Code], so the plan limit is unchanged.
- [Assumption BA-7] default role name is "Satıcı" (the platform and v1 UI are Azerbaijani-first); the UI shows the template label for `source_template_key = 'seller'` in other locales.

<a id="s8-3"></a>
### 8.3 `set_user_role` (changed)
- New signature `set_user_role(p_actor uuid, p_user uuid, p_role text, p_store_role_id uuid DEFAULT NULL)`. Because Postgres treats a new parameter list as a new function, the migration `DROP`s the 3-argument version and creates the 4-argument one in one transaction; existing callers with named arguments keep working (PostgREST, `bootstrap.ts`, `provision-steps.ts` [Code]).
- When `p_role = 'staff'` it writes `store_role_id = p_store_role_id` together with `role` (one `UPDATE`, B3); `NULL` lets the trigger pick the default. `p_store_role_id` must belong to the store (composite FK) — `RB021 invalid_role` (422) otherwise.
- It stays the low-level primitive (owner bootstrap and provisioning use it with `p_actor = p_user`). It does not check team permissions; team routes call `change_team_member` (§8.1), which does.
- Audit row gains `old_store_role_id`, `new_store_role_id`.

---

<a id="s9"></a>
## 9. Enforcement

<a id="s9-1"></a>
### 9.1 API [Decision S38, S44]
**Shared list** — new file `lib/common/src/permissions.ts` (exported from `lib/common/src/index.ts` [Code: package exists]):
```ts
export const PERMISSIONS = [
  "products.view", "products.manage", "stock.view", "stock.manage", "counter.view", "counter.manage",
  "orders.view", "orders.manage", "money.view", "money.manage", "coupons.view", "coupons.manage",
  "storefront.view", "storefront.manage", "employees.view", "employees.manage", "customers.view",
  "refunds.approve", "money.out", "discounts.override", "stock.adjust", "orders.cancel",
  "orders.delivery_fee", "reviews.moderate",
] as const;
export type Permission = (typeof PERMISSIONS)[number];
```

**Middleware** — new `artifacts/api-server/src/middlewares/requireTeam.ts`:
```ts
// Replaces requireStaffOrAdmin and requireAdmin on team routes. One RPC loads role + permissions.
export async function requireTeam(req: Request, res: Response, next: NextFunction): Promise<void> {
  const user = await verifyBearerUser(req, res, { logContext: "team" });
  if (!user) return;
  const storeId = storeIdOf(req);
  const db = createStoreDb(getAdminSupabase(storeId), storeId);
  const { data, error } = await db.rpc("get_team_access", { p_user: user.id }).maybeSingle();
  if (error) { /* 500 as today (SHL-004): never masked as 401/403 */ return; }
  if (data?.role !== "admin" && data?.role !== "staff") { res.status(403).json({ error: "forbidden" }); return; }
  req.user = { id: user.id }; req.admin = db; req.userRole = data.role;
  req.storeRole = data.store_role_id ? { id: data.store_role_id, name: data.store_role_name } : null;
  req.permissions = new Set(data.permissions as Permission[]);
  next();
}
export const can = (req: Request, p: Permission): boolean => req.userRole === "admin" || req.permissions?.has(p) === true;
export const canAny = (req: Request, ps: readonly Permission[]) => ps.some((p) => can(req, p));
export const requirePermission = (...anyOf: Permission[]) => (req: Request, res: Response, next: NextFunction) =>
  canAny(req, anyOf) ? next() : void res.status(403).json({ error: "missing_permission" });
export const requireAll = (...all: Permission[]) => (req: Request, res: Response, next: NextFunction) =>
  all.every((p) => can(req, p)) ? next() : void res.status(403).json({ error: "missing_permission" });
export const ownerOnly = (req: Request, res: Response, next: NextFunction) =>
  req.userRole === "admin" ? next() : void res.status(403).json({ error: "owner_only" });
```
- `requireAdmin` stays for owner-only routes (§4.4) but its 403 body becomes `{ error: "owner_only" }` (S38). `requireCourier`, `requireUser`, `requireSuperAdmin` are unchanged.
- 401/500 behaviour is unchanged (SHL-004, SHL-007).
- Sentry tag: add `store_role_id` next to `user_role` in `lib/observability.ts` (A5) [Code: `scope.setTag("user_role", …)` at line 75].

**Registry (single source, Y3)** — `artifacts/api-server/src/lib/route-permissions.ts`:
```ts
// "METHOD path" → permission expression. "a|b" = any of; "a+b" = all of; "OWNER" = owner only; "TEAM" = any team member.
export const ROUTE_PERMISSIONS: Record<string, string> = { "GET /admin/bank": "money.view", /* … Appendix A … */ };
export const RPC_PERMISSIONS: Record<string, string> = { record_expense: "counter.manage|money.out", /* … Appendix B … */ };
```
- Each route declares its guard from the registry: `router.get("/admin/bank", requireTeam, guard("GET /admin/bank"), handler)`, where `guard()` reads the expression. A unit test walks the Express router stack and fails when a team route has no registry entry or the registry names a missing route.
- Each DB function that checks a permission has `COMMENT ON FUNCTION … IS 'perm:<expr>'`. A pgTAP test reads `pg_proc`/`obj_description` and compares with `RPC_PERMISSIONS` (exported to a JSON fixture by a script).
- CI lint (after phase F3): new code may not add `userRole ===`/`!==` in `routes/**` or `role = 'admin'|'staff'`/`ARRAY['admin','staff']` in new migrations, except an allowlist (eligibility functions of §3.3, `set_user_role`, owner-only checks).

<a id="s9-2"></a>
### 9.2 Inline branches in route handlers [Code → Decision]
| File:line (today) | Today | After |
|---|---|---|
| `inventory-variant-update.ts:25,29` | `staff` cannot change `price`, `is_default` | `!can(req,"products.manage")` → 403 `missing_permission` |
| `inventory-variant-update.ts:34,172` | cost fields only `admin` | `can(products.manage) && can(money.view)` |
| `inventory-variants.ts:26,44,65,88,96,110` | cost columns and create rules by role | cost → `money.view`; create → `products.manage|stock.manage` |
| `admin/receipts-list.ts:62,94,112,156,183`, `receipts-update.ts:67,85,89`, `receipt-lines.ts:106`, `receipts-detail.ts:41,80,93,109` | `additional_costs`, `unit_cost` only `admin` | `money.view` |
| `admin/counter-sales.ts:20 forRole`, `:121`, `:152`, `:164`, `:189`, `:217` | owner-only fields; non-owner sees own sales | fields and all sales → `money.view` |
| `admin/cash-box.ts:58`, `courier-handovers.ts:79` (`hideFromSeller`), `courier-handovers.ts:21` | totals/period/balances hidden for non-owner | `money.view` (rename helper `hideWithout(req, "money.view", keys)`) |
| `admin/courier-units.ts:27 forRole`, `:65`, `:121` | `owed_amount`, `waived_amount` null for non-owner | `money.view` |
| `admin/orders.ts:212,228` | non-owner: no fee, only `SELLER_STATUSES` → 403 `owner_only` | fee → `orders.delivery_fee`; other statuses → `orders.cancel`; 403 `missing_permission` |
| `admin/order-attempts.ts:43` | refund amounts only owner | `money.view` |
| `admin/gift-boxes.ts:47,97`, `gift-box-batches.ts:70` | cost only owner | `money.view` |
| `admin/inventory-signals.ts:175,238` | reorder count / cost only owner | reorder count → `stock.adjust`; cost → `money.view` |
| `admin/returns.ts:150,176` | non-owner sees own returns only | `refunds.approve` sees all |
| `admin/stocktake-lines.ts:178,264` | `staff` edits own lines only | `stock.adjust` edits all |
| `admin/stocktakes-crud.ts:80,117` | opening count only owner; `staff` sees own | `stock.adjust` |
| `admin/inbox.ts:37,58` + `lib/inbox.ts itemsForRole` | keys and events by role | keys by permission (§10.3); events feed owner only |
| `lib/observability.ts:75,114` | tag `user_role` | keep; add `store_role_id` |

<a id="s9-3"></a>
### 9.3 DB functions [Decision S43; full list Appendix B]
- **Rule:** a DB permission check is meaningful only where the actor is a parameter (`p_actor`, `p_actor_id`, `p_session_user`) or a column of the row (`created_by`, `cashier_id`). `auth.uid()` is `NULL` for API writes (service role), so no permission check may depend on it.
- Replace `money_role(p, ARRAY['admin'])` / `cash_box_role(p, ARRAY[...])` / inline `u.role = 'admin'` with `PERFORM public.require_permission(p, ARRAY['<key>'])` (or `public.has_permission(p, '<key>')` where the outcome changes rather than fails). Mapping per function: Appendix B.
- Outcome branches become permission branches, e.g. in `create_customer_return`:
  `CASE WHEN public.has_permission(p_actor, 'refunds.approve') THEN 'posted' ELSE 'needs_owner' END`.
- Eligibility checks (who can be a carrier, an assignee, the person in a cash movement) keep `role IN (...)`; they are allowlisted in the lint.
- **Price trigger (Y2):** after migration R4 closes browser writes on `product_variants`, drop trigger `product_variants_guard_price` and function `trg_guard_staff_price_update`. They never fire for API writes today [Code]. Price protection = API (`products.manage`) only; a pgTAP test asserts `authenticated` has no UPDATE on `product_variants`.
- `money_role` and `cash_box_role` are dropped in F4 once no function calls them (test: no dependency in `pg_proc` bodies).

<a id="s9-4"></a>
### 9.4 RLS: closing the browser leak (resolves B4) [Decision S34]
**Approach.** The API (service role) is the only write path, and every direct browser read of team data is gated by the same permission as the matching API route. Concretely, in migration R4:

1. **Close browser writes** on every catalog/stock table the SPA never writes [Code: no client writes in `artifacts/store/src`]:
```sql
REVOKE INSERT, UPDATE, DELETE ON
  public.suppliers, public.variant_barcodes, public.product_option_types, public.product_option_values,
  public.variant_option_values, public.categories, public.category_translations, public.product_categories,
  public.product_images, public.product_specs, public.product_translations, public.product_variants, public.products
FROM anon, authenticated;
```
   and drop their write policies (Appendix C, rows marked *drop-write*). Extend `client_writes_closed.test.sql` from 13 to 26 tables. Not touched: `cart_items`, `wishlists` (customers' own rows), `users` column grants, `store_settings` (owner-only today; out of RBAC scope, listed in §18 for a follow-up).
2. **Replace every role-named read policy** with a permission policy (Appendix C). Examples:
```sql
DROP POLICY "Orders: staff read" ON public.orders;
CREATE POLICY "Orders: team read" ON public.orders FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('orders.view')));

DROP POLICY "CustomerReturns: admin and own staff read" ON public.customer_returns;
CREATE POLICY "CustomerReturns: team read" ON public.customer_returns FOR SELECT TO authenticated
  USING ((SELECT public.has_my_permission('refunds.approve'))
         OR (created_by = (SELECT auth.uid())
             AND ((SELECT public.has_my_permission('orders.view')) OR (SELECT public.has_my_permission('counter.view')))));

DROP POLICY "Categories: public read" ON public.categories;
CREATE POLICY "Categories: public read" ON public.categories FOR SELECT TO public
  USING (private.category_is_visible(id)
         OR (SELECT public.has_my_permission('products.view'))
         OR (SELECT public.has_my_permission('stock.view')));
```
3. **Owner-only policies stay** (`is_admin()`, 72 policies): the owner passes every permission, and these tables are read only through the API by employees.
4. **Guard test** (pgTAP, blocks F5): no row in `pg_policies` for schema `public` has a `qual`/`with_check` containing `'staff'` or `ARRAY['admin'` (allowlist empty).

**Result.** A Marketer (no `orders.view`) calling `GET /rest/v1/orders` with their own JWT gets 0 rows; a Seller gets the orders they already see in the UI. No employee can write any catalog or stock table from the browser.

<a id="s9-5"></a>
### 9.5 UI gating [Decision S39, S42]
- `GET /admin/me` (§13.1) is the source. `AdminRoleContext` becomes `{ role, userId, storeRole, permissions, can(p), features }`; `isAdmin`/`isStaff` are replaced by `can(...)` (138 uses in 41 files [Code]).
- `modules.ts`: `adminOnly?: true` → `perm?: string` (same expression syntax as the registry) or `owner?: true`. `canSee(ctx, item)` evaluates it; `isStaffAllowedAdminPath` is deleted.
- Tab → permission: dashboard `money.view`; till tabs `counter.view`; orders `orders.view`, reservations/returns `orders.view|counter.view`, courier units `orders.view`; products `products.view`, categories `products.manage|stock.manage`, brands `products.view`, gift boxes `stock.view`; inventory `stock.view`, receipts `stock.view`, stocktakes `stock.view`, reorder `stock.adjust`, suppliers `stock.view`, losses `money.view`; money summary `money.view`, cash `counter.view`, courier cash `counter.view`, debts `counter.view`, reports `money.view`; customers list `customers.view`, coupons `coupons.view`, comments `reviews.moderate`; banners/pages `storefront.view`; settings, plan, audit `owner`. New **Team** module (U1): `/admin/team` (`employees.view`), `/admin/team/roles` (`employees.view`; edit controls owner only).
- `AdminLayout.tsx`: first visible module instead of "staff → `/admin/counter`". With the B3 invariant a staff member always has a role; the "no role yet" screen stays only as a fallback for an empty role.
- Buttons: `isAdmin && <Button>` → `can("…") && …` with the same key as the route.
- Refresh `GET /admin/me` on window focus and on navigation, so a changed role changes the menu without sign-in.
- Old API fallback: if `GET /admin/me` returns 404 (API not yet deployed), derive the legacy view from `users.role` as today.

<a id="s9-6"></a>
### 9.6 Effect timing and sessions [Code + Decision]
- API and RLS read the role on every request → a change applies on the next request; no sign-in needed (T6).
- Reducing permissions does not end sessions. Removing an employee (`→ customer`) ends all sessions (`revokeSessions`) as today [Code]. Changing to/from courier ends sessions (different app screen; S18).
- A removed employee's old access token can call PostgREST for up to 1 hour, but RLS now checks permissions, and `customer` has none.

---

<a id="s10"></a>
## 10. Approval flow for sensitive actions (resolves B2) [Decision S29]

<a id="s10-1"></a>
### 10.1 Rule
1. A person **with** the approving permission performs the action **directly** (no pending state).
2. A person **without** it, but with the base permission, creates a **pending** request (the existing status names stay in the DB: `needs_owner`, `waiting_owner`).
3. **Anyone with the approving permission** sees pending requests of that type (list + inbox) and approves or rejects them. The owner always can.
4. The decision, the approver and the time are kept on the record (as today) and in `audit_log`.
5. A holder may approve a request they created before they were given the permission (no four-eyes rule in v1, [Assumption BA-3]).
6. Notifications: in-app only (inbox badge, list filter). WhatsApp approval messages are not implemented today and are not added (BA-2).
7. UI text says "Təsdiq gözləyir" / "Awaiting approval", never "owner".

This supersedes v1 §4.2/§4.3/§6.3 and S2.

<a id="s10-2"></a>
### 10.2 State table
| Action | Base permission | Created as pending when the actor lacks… | Pending status [Code] | Who sees and approves | Approve / reject endpoints |
|---|---|---|---|---|---|
| Counter sale over a seller limit (discount, below cost, debt) | `counter.manage` | `discounts.override` | `counter_sales.status = 'needs_owner'` (`post_counter_sale`) | `discounts.override` (post); `refunds.approve` (void) | `POST /admin/counter/sales/:id/post-pending`; `POST /admin/counter/sales/:id/void`; creator: `…/withdraw` |
| Customer return / refund | `orders.manage` or `counter.manage` | `refunds.approve` | `customer_returns.status = 'needs_owner'` (`create_customer_return`) | `refunds.approve` | `POST /admin/returns/:id/approve`, `/reject` |
| Courier cash handover | `counter.manage` | `money.manage` | `courier_handovers.status = 'waiting_owner'` (`record_courier_handover`) | `money.manage` | `POST /admin/courier-handovers/:id/confirm`, `/reopen` |
| Cash close with difference > 5 AZN | `counter.manage` | `money.manage` | `cash_closes.needs_owner = true` (`close_cash_box`) | `money.manage` | `POST /admin/cash/closes/:id/approve` |
| Hard limits that **refuse** instead of waiting: above-list over setting (`ST083`), 0.00 line (`ST093`), reservation below list, status/address/redeliver/move on the way (`DL044`, `OR015`) | various | the key in §4.3 | — (refused) | holder acts directly | — |

DB functions change accordingly (Appendix B): `has_permission(actor, '<approving key>')` replaces `role = 'admin'` in each branch; approve functions call `require_permission(actor, ARRAY['<approving key>'])`.

<a id="s10-3"></a>
### 10.3 Inbox ("Sizi gözləyir") [Decision S42]
`itemsForRole(role)` → `itemsFor(permissions)`:
| Key | Shown when the user has |
|---|---|
| `counter_needs_owner` (rename label only) | `discounts.override` |
| `orders_pending` | `orders.manage` |
| `low_stock` | `stock.view` |
| `holds_overdue` | `orders.view` or `counter.view` |
| `reviews_pending` | `reviews.moderate` |
| Events feed (`fetchAdminEvents`) | owner only (v1) |

Pending returns, handovers and cash closes are shown on their own pages filtered by the approving permission (as today for the owner). Adding them to the inbox is out of scope.

---

<a id="s11"></a>
## 11. Employee management rules and privilege escalation (resolves Y4) [Decision S3, S35]

<a id="s11-1"></a>
### 11.1 Who can do what
| Action | Owner | Holder of `employees.manage` |
|---|---|---|
| Create, copy, edit, delete roles | ✓ | — (S3) |
| Add an employee (`staff` with an existing role, or courier) | ✓ | ✓ within §11.2 |
| Change an employee's role (staff → staff, staff ↔ courier) | ✓ | ✓ within §11.2 |
| Remove an employee (`→ customer`) | ✓ | ✓ within §11.2 |
| Rename an employee (S24) | ✓ | ✓ within §11.2 |
| Resend invite (S14) | ✓ | ✓ within §11.2 |
| Reset an employee's password | ✓ | — (§4.4) |
| Touch the owner | — (ST043) | — |

<a id="s11-2"></a>
### 11.2 Subset rule (checked in `change_team_member` / `assign_store_role` and mirrored in the API)
For an actor **A** (not the owner) acting on a target **T**:
1. **T ≠ A** — nobody changes their own role or removes themselves (`RB022 cannot_change_own_role`; existing `cannot_demote_self` stays for the owner).
2. **T is not the owner** (`cannot_demote_admin`, `ST043`).
3. **T's current permission set ⊆ A's permissions** — A cannot demote or remove someone stronger (`RB023 target_stronger_than_actor`).
4. **The new role's permission set ⊆ A's permissions** — A cannot hand out what A lacks (`RB024 cannot_assign_stronger_role`).
5. **T does not hold `employees.manage`** — peers cannot remove each other (`RB025 target_manages_employees`).
6. **Courier equivalence:** for rules 3 and 4 a courier counts as holding `{orders.manage, money.manage}` (couriers carry cash and create courier debts). So making someone a courier, or changing/removing a courier, needs both keys.
7. S18 (courier with open deliveries or unsettled cash → `RB030 courier_has_open_work`) and S19 (open till → `RB031 till_open`) apply to everybody, the owner included.
8. Plan seat limit unchanged (`checkQuota(staff_seats)`, `ST152`).

**Concurrency.** `change_team_member` and `assign_store_role` lock the target `users` row `FOR UPDATE` and the old/new `store_roles` rows `FOR SHARE`; `save_store_role` locks the role `FOR UPDATE`. A role edited during an assignment therefore waits, and the subset check sees the final set.

---

<a id="s12"></a>
## 12. Dependency: employee sign-in and invites (D5)

<a id="s12-1"></a>
### 12.1 How it works today [Code]
| Step | Behaviour | Source |
|---|---|---|
| Owner adds employee | Name, phone, role; no password field (by design) | `routes/admin/users.ts` |
| Account | Password-less Auth user `<digits>.<store_id>@phoneauth.internal` | `users.ts:218` |
| Invite | **None sent** | `users.ts` |
| First sign-in | `/admin` → phone → `POST /auth/otp/request` (WhatsApp code) → code + new password → `POST /auth/otp/verify` (`new_password`) | `useAdminSignIn.ts`, `routes/auth.ts` |
| Later | phone + password `POST /auth/password/login` | `routes/auth-password.ts` |
| Code-only sign-in | `POST /auth/otp/verify` without `new_password` issues a session even for a team member who has a password | `routes/auth.ts:90-114` |
| Owner resets password | `POST /admin/users/:id/reset-password` | `admin/user-passwords.ts` |
| Removal | `→ customer`, sessions revoked | `users.ts:382` |

<a id="s12-2"></a>
### 12.2 Gaps closed with this work [Decision S36, S37, S46]
| # | Gap | Change | Phase |
|---|---|---|---|
| A1 | Employee sign-in never tested live | E2E: add → first sign-in (code + password) → panel → role change → menu changes without sign-in → removal → session ends. Needs a second test phone. | F0, **blocks F5** |
| A2 | No invite | On add (and `resend-invite`): WhatsApp "{store} sizi komandaya əlavə etdi. Giriş: {admin URL}". Result stored in `staff_invites`. A failed send never fails the add (U6). Rate: 1 per 10 min and 5 per day per employee (S14) → 429 `invite_rate_limited`. | F0 |
| A3 | Owner cannot see activation | `GET /admin/users?role=team` returns `has_password`, `last_sign_in_at`, `invite_status` (§13.3) | F0 |
| A4 | Code-only shortcut for team members | For `admin`/`staff`/`courier` **with** a password, `/auth/otp/verify` without `new_password` returns 400 `password_required` (they use password login or "forgot password", which sets a new one). Team members without a password must set one (first sign-in). [Decision S46] | F0 |
| A5 | WhatsApp unavailable | Add still succeeds; invite status `failed` with reason; the employee's first sign-in fails with 503 `messaging_unavailable` as today; owner sees the reason (S10). | F0 |
| A6 | Staff without a role | Impossible after R1 (invariant §6.4). Keep the "no role yet / empty role" screen as a fallback. | F5 |

---

<a id="s13"></a>
## 13. API contract

All new or changed endpoints go into `lib/api-spec/openapi.yaml`; Zod and hooks are regenerated (`pnpm --filter @workspace/api-spec run codegen`) [Code: AGENTS.md]. Errors keep the house style `{ "error": "<snake_case>" }`.

<a id="s13-1"></a>
### 13.1 Session
| Endpoint | Guard | Response |
|---|---|---|
| `GET /admin/me` | `requireTeam` | `{ role: "admin"|"staff", user_id, store_role: {id, name} | null, permissions: Permission[], features: { role_editor: boolean } }` |

<a id="s13-2"></a>
### 13.2 Roles
| Endpoint | Guard | Body | Response / errors |
|---|---|---|---|
| `GET /admin/permissions` | `employees.view` | — | `[{ key, module, kind, requires, sort_order, label_key }]` |
| `GET /admin/role-templates` | `employees.view` | — | `[{ key, label_key, description_key, permissions[] }]` |
| `GET /admin/roles` | `employees.view` | — | `[{ id, name, description, source_template_key, is_default, permissions[], member_count, members: [{id, full_name}] }]` |
| `POST /admin/roles` | owner, flag `role_editor` | `{ name, description?, template_key }` **or** `{ name, description?, source_role_id }` | 201 `{ id }`; 409 `role_limit_reached`, 409 `role_name_taken`, 400 `invalid_source` |
| `PUT /admin/roles/:id` | owner, flag | `{ name, description?, permissions: Permission[] }` | 200 `{ added, removed, member_count }`; 422 `unknown_permission`, 422 `invalid_permission_set` (`missing: [{key, requires}]`), 409 `role_name_taken` |
| `DELETE /admin/roles/:id` | owner, flag | — | 204; 409 `role_is_default`; 409 `role_in_use` (`members: [{id, full_name}]`) |

<a id="s13-3"></a>
### 13.3 Team members
| Endpoint | Guard | Body / query | Response / errors |
|---|---|---|---|
| `GET /admin/users` (changed) | `role=team|staff|courier|admin` → `employees.view`; `role=customer` → `customers.view`; no `role` → both | as today `{ page, role, q }` | Rows add `store_role: {id,name}|null`; for team rows also `has_password`, `last_sign_in_at`, `invite_status: "sent"|"failed"|null`, `invite_error`. Phones in full (S21). |
| `POST /admin/users` (changed, backward compatible) | `employees.manage` | `{ phone, full_name?, role: "staff"|"courier", store_role_id? }` — `role` **kept** (O1); `store_role_id` optional (default role when absent) | as today + `store_role`, `invite_status`; existing customer → `promoted: true` (S22); 409 `already_staff`; 403 `plan_limit_reached`; §11 errors |
| `PATCH /admin/users/:id/role` (changed) | `employees.manage` | `{ role: "customer"|"staff"|"courier", store_role_id? }` | as today; §11 errors; 409 `courier_has_open_work` (S18), 409 `till_open` (S19) |
| `PUT /admin/users/:id/store-role` (new) | `employees.manage` | `{ store_role_id }` (staff → staff only) | 200 `{ old_store_role_id, store_role_id }`; 409 `target_not_staff`; §11 errors |
| `PATCH /admin/users/:id` (new, S24) | `employees.manage` | `{ full_name }` (phone not editable in v1) | 200; §11 errors |
| `POST /admin/users/:id/resend-invite` (new, S14) | `employees.manage` | — | 200 `{ invite_status }`; 429 `invite_rate_limited` (`retry_after_s`); 503 `messaging_unavailable` (S10); §11 errors; audit `resend_invite` |
| `POST /admin/users/:id/reset-password` | owner (unchanged) | — | unchanged |

<a id="s13-4"></a>
### 13.4 Error codes
| HTTP | `error` | Source |
|---|---|---|
| 403 | `missing_permission` | `requirePermission`, `RB001` |
| 403 | `owner_only` | `requireAdmin`/`ownerOnly`, existing `DL044` mapping [Code] |
| 403 | `forbidden` | signed in but not a team member |
| 409 | `role_limit_reached` (`RB010`), `role_name_taken` (`RB011`), `role_is_default` (`RB014`), `role_in_use` (`RB015`), `target_not_staff` (`RB020`), `courier_has_open_work` (`RB030`), `till_open` (`RB031`) | §8, S18, S19 |
| 422 | `unknown_permission` (`RB012`), `invalid_permission_set` (`RB013`), `invalid_role` (`RB021`) | §8 |
| 400 | `invalid_source` (`RB016`), `password_required` | §8, §12 |
| 403 | `cannot_change_own_role` (`RB022`), `target_stronger_than_actor` (`RB023`), `cannot_assign_stronger_role` (`RB024`), `target_manages_employees` (`RB025`) | §11 |
| 429 | `invite_rate_limited` | §12 |
| 404 | `feature_off` | role editor flag off (§14.3) |

The SPA treats every 403 the same way today [Code: `cash-api.ts:122`, `counterSaleError.ts:22`], so the new bodies do not break old screens.

---

<a id="s14"></a>
## 14. Migration and rollout plan

<a id="s14-1"></a>
### 14.1 Phases
Principle: each phase ships alone and keeps the previous behaviour; `users.role` values never change.

| Phase | Content | Behaviour change | Rollback |
|---|---|---|---|
| **F0 — Sign-in** | §12.2 A1 (E2E), A2, A3, A4, A5; `staff_invites` table (can ship in R1) | Invites, activation status, code-only shortcut closed | Code revert |
| **F1 — Schema + backfill (migration R1)** | §6 tables, seed (§4, §5), `users.store_role_id`, indexes, §7 functions, §8 RPCs, default-role trigger, backfill (`UPDATE users SET store_role_id = NULL WHERE role='staff' AND store_role_id IS NULL`), invariant `CHECK` + `VALIDATE`, `set_user_role` new signature, registries (§6.6) | None for users (old API still checks `users.role`). Every seller now has the default "Satıcı" role. | Down migration drops new objects (no data loss: roles exist only as copies) |
| **F2 — API (deploy)** | `requireTeam`, registry, Appendix A guards, §9.2 branches, `GET /admin/me`, team endpoints with `change_team_member`. **T2 must be green** | None for Seller (parity) | Code revert; DB keeps working with either API |
| **F3 — DB functions (migrations R3a…)** | Appendix B, one small migration per function family; then drop `money_role`, `cash_box_role` | None for Seller | Re-create previous definitions |
| **F4 — RLS (migration R4)** | §9.4 / Appendix C; drop price trigger; tests of §15.3 | Browser can no longer write catalog/stock tables; employees read only what their permissions allow | Re-create previous policies (kept in the migration as comments) |
| **F5 — UI + role editor** | Team module, role editor, menu by permissions, add-employee role picker; flag `role_editor` | Owners can create roles. Sellers see the screens of BA-1. | Flag off (UI only) — **forward-only for data** (§14.2) |
| **F6 — Clean-up** | Delete `isStaffAllowedAdminPath`, unused `ownerOnly`/`requireStaffOrAdmin`; update `docs/design-notes/roles-and-permissions.md`, `docs/rules/01-stores-and-accounts.md` §1 ("No Menecer/Anbardar in v1" is superseded), new row in `docs/decisions.md` (S8); archive this spec under `docs/archive/` per AGENTS.md | None | — |

Ordering constraints: F1 before F2 (API needs `get_team_access`). F2 before F4 is **not** required for safety (F4 only narrows browser access, and the API ignores RLS), but F4 must be complete before F5, because custom roles (e.g. Marketer) exist only from F5. F0-A1 must pass before F5.

<a id="s14-2"></a>
### 14.2 Point of no return (O6) [Decision S40]
After F5 some stores have custom roles. Reverting F2–F4 would turn every `staff` back into a full seller (a Marketer would get till and orders). Therefore after F5 opens for a store: **forward fixes only**. F5 opens first for 2–3 pilot stores (flag allowlist), then for all.

<a id="s14-3"></a>
### 14.3 Feature flag (O7) [Decision S39]
- API environment variable `RBAC_ROLE_EDITOR` = `off` | `all` | comma-separated store ids. Exposed as `features.role_editor` in `GET /admin/me`.
- It controls **only** the role editor (create/edit/delete roles; role picker shows only the default role when off). Permission **enforcement is always on** from F2 and does not depend on the flag.
- When off, `POST/PUT/DELETE /admin/roles` return 404 `feature_off`.
- Not stored in `store_settings`, because the owner can write that table today [Code: policy "Admin write store_settings"].

<a id="s14-4"></a>
### 14.4 Project rules that apply [Code: `AGENTS.md`]
Design note under `docs/design-notes/` committed and reviewed before code (phase work); new files over 200 lines need a reason in the design note; `pnpm run docs:index`, `docs:size` (350 KB); "never invent a name" (schema-verifier); migrations never against production; every new table gets RLS and tenant policies.

---

<a id="s15"></a>
## 15. Test plan

<a id="s15-1"></a>
### 15.1 Test matrix
| # | What | How | Gate |
|---|---|---|---|
| T1 | Inventory stays in sync | Script (kept in CI): route × guard from the Express stack vs `ROUTE_PERMISSIONS`; `pg_proc` comments vs `RPC_PERMISSIONS`; `pg_policies` scan for role names | every PR |
| T2 | Seller = old `staff` | Integration: for each of the 229 team routes, call as a pre-F2 `staff` (snapshot) and as a Seller → same status code. Allowed differences: only the three in §5.2. Same for the RPCs of Appendix B (ok / `RB001`) | F2 |
| T3 | Each template | For each template: one allowed and one refused call per module (API 2xx/403, RPC ok/`RB001`, RLS rows/0 rows) | F2–F4 |
| T4 | Security | Owner never gets 403 on a team route; owner role cannot be assigned or changed; §11 rules 1–6 each refused; cross-store `store_role_id` refused (composite FK); templates not writable (API and DB); `store_role_id` not writable from the browser; `has_permission` not executable by `authenticated` | F1–F2 |
| T5 | Live sign-in | §12.2 A1 on a test store with a second phone | F0, blocks F5 |
| T6 | Effect timing | Remove a key → next API call 403 and next RLS read 0 rows, no sign-in | F2, F4 |
| T7 | Store isolation regression | `store-isolation-matrix.integration.test.ts`, `store-isolation-cross-ids.integration.test.ts` extended to the new tables [Code: files exist] | F1 |
| T8 | B3 race | With the old API: add a seller after R1 → has the default role; courier → staff → has the default role; staff → customer → `store_role_id` NULL | F1 |

<a id="s15-2"></a>
### 15.2 Edge cases to cover
- Approval flow (§10.2): each row × {actor with key, actor without key} → direct vs pending; approver with key, approver without key (403).
- Expense rule: Seller cash today ✓, card/bank ✗ (`ST170`), yesterday ✗; Accountant any ✓.
- Stocktakes: Seller sees/edits own only; Stockkeeper all.
- Role delete: default role → 409; role with members → 409 with names; empty role → 204 and audit snapshot.
- 21st role → 409; two parallel creates at 19 roles → only one succeeds (advisory lock).
- `save_store_role` with `orders.cancel` but without `orders.manage` → 422 `invalid_permission_set`.
- Courier rules (S18, §11.2-6), till open (S19).

<a id="s15-3"></a>
### 15.3 pgTAP tests (new files under `supabase/tests/`)
1. `rbac_catalog.test.sql` — 24 keys; TS list equals the table (fixture); each template closed under `requires`; Seller equals the 7 keys of §5.1.
2. `rbac_functions.test.sql` — `has_permission` not executable by `anon`/`authenticated`; `has_my_permission` returns only the caller's answer; owner always TRUE; courier/customer FALSE; extend `function_hardening.test.sql`.
3. `rbac_default_role.test.sql` — invariant holds; trigger fills/clears; default role cannot be deleted; concurrent first-staff inserts create one default role.
4. `rbac_policies.test.sql` — no policy in `public` names `'staff'` or `ARRAY['admin'`; `client_writes_closed` extended to 26 tables; `authenticated` has no UPDATE on `product_variants`.
5. `rbac_recursion.test.sql` — as an employee, selecting `store_roles` with `employees.view` works (no recursion error) (O9).
6. `purge_store_data.test.sql` (extend) — a store with roles, invites and staff purges cleanly (O8).

<a id="s15-4"></a>
### 15.4 Performance
Compare admin p95 latency before/after F2 on the same data. Expected: +1 indexed lookup (the `get_team_access` RPC replaces the current `users` select, so the number of round trips stays the same). No load test needed.

---

<a id="s16"></a>
## 16. Decision register

Format: decision → one-line rationale. Status: **Agreed** (Ilkin, 20 Dec 2026), **Revised** (this version changes an agreed decision, with the reason), **New** (this version), **[Assumption]** (business call, §16.4).

<a id="s16-1"></a>
### 16.1 First PO round (S1–S13)
| # | Decision | Status / rationale |
|---|---|---|
| S1 | Add `stock.adjust` and `orders.cancel` to keep the seller/owner boundary | Agreed. `orders.cancel` scope clarified as "order overrides" (S28). |
| S2 | Approvals go to the owner only | **Revised by S29** (B2): holders of the approving key also approve. |
| S3 | Only the owner creates/edits/deletes roles | Agreed; enforced in the RPCs (§8.1). |
| S4 | Customer list under `orders.view` | **Revised by S30**: under the new `customers.view` (otherwise Seller gains all customer phones). |
| S5 | `counter.view` = own sales; all sales = `money.view` | Agreed (today's behaviour). |
| S6 | Cost and margin only with `money.view` | Agreed (today's behaviour). |
| S7 | A role with members cannot be removed | Agreed; now enforced by `ON DELETE RESTRICT` (S33). |
| S8 | Record that "no Menecer/Anbardar in v1" is superseded | Agreed; row in `docs/decisions.md` in F6. |
| S9 | Code is the baseline; Seller has no `products.manage` | Agreed; **extended by S31** to the whole API boundary. |
| S10 | WhatsApp down → clear error to the owner, no other channel | Agreed (§12.2 A5). |
| S11 | Role limit | Agreed → S27 (20). |
| S12 | Template changes never change copies | Agreed (§6.1). |
| S13 | `orders.delivery_fee` separate, in no template | Agreed. |

<a id="s16-2"></a>
### 16.2 Process/UX audit answers (S14–S27)
| # | Decision | Status / rationale |
|---|---|---|
| S14 | Resend invite: 1 per 10 min, 5 per day; invite never expires; "copy link"; audited | Agreed; storage = `staff_invites` (S36). |
| S15 | UI says "Sil"; no archive or restore; role with members cannot be deleted | Agreed in UX; **technique revised by S33** (hard delete + audit snapshot instead of `archived_at`). The goal "audit keeps the role name" is met by the snapshot. |
| S16 | Copy an existing role; label comes from the original template | Agreed (`create_store_role` with `p_source_role_id`). |
| S17 | Seats: `staff` + `courier`, owner not counted; promotion uses a seat | Agreed [Code: `trg_enforce_staff_plan_limit`]. |
| S18 | Courier with open work cannot be changed or removed | Agreed (`RB030`); also applies to the owner. |
| S19 | Employee with an open till cannot be removed | Agreed (`RB031`). |
| S20 | Editing a role with members shows a confirmation with names and changes | Agreed (UI; `PUT` returns `added/removed/member_count`). |
| S21 | Full phone numbers in the team list | Agreed. |
| S22 | Promoted customer: one line in the result | Agreed (`promoted: true`). |
| S23 | "Last sign-in" shown | Agreed; source and index in S37. |
| S24 | Name editable by owner and `employees.manage`; phone not editable | Agreed; new `PATCH /admin/users/:id`. |
| S25 | Same page on phone (cards), sticky save | Agreed (UI). |
| S26 | No "seasonal" flag | Agreed. |
| S27 | Max 20 roles per store | Agreed; advisory lock makes it race-free. |

<a id="s16-3"></a>
### 16.3 Engineering audit resolutions (S28–S52, new)
| # | Finding | Decision | Rationale |
|---|---|---|---|
| S28 | Y5 | `orders.cancel` covers all **order overrides**: cancel (also on the way), cancel a failed order, move orders on their way, address after dispatch, redeliver beyond the limit, non-delivery statuses | These are exactly today's owner-only order branches [Code: `DL044`, `OR015`, `redeliver_order`, `SELLER_STATUSES`]; one key keeps the catalog small. |
| S29 | **B2** (PO decision 2) | Holder of the approving key acts directly and approves pending requests; owner always; in-app only; table §10.2 | Removes the contradiction; matches the audit's proposal; no new keys. |
| S30 | B1 gain | New `customers.view` (view-only module); only Manager has it | Seller must not gain all customer phones; customer list is its own NAV module already [Code: `modules.ts`]. |
| S31 | **B1** (PO decision 1) | Seller = exact API boundary of today's `staff` (§5.2): catalog upkeep and variant edits under `stock.manage`, expenses and cash movements under `counter.manage` + rule, reviews under new `reviews.moderate`; reorder, supplier delete under `stock.adjust`; Seller has no `products.view` | Migration must not change anyone's rights (S9's intent). Verified by script: 0 losses, 0 gains. |
| S32 | **B3** | Default role assigned in the DB by trigger; invariant `(role='staff') = (store_role_id IS NOT NULL)`; default role not deletable; changing the default not in v1 | Covers every write path including the old API; no transition window. |
| S33 | O3 | Hard delete for roles, snapshot in `audit_log` | Soft delete added filters, partial indexes and race handling for no user benefit (no archive UI). |
| S34 | **B4** | API is the only write path for catalog/stock tables; every role-named policy becomes a permission policy or is dropped; owner-only policies unchanged; pgTAP guard | Closes the leak and the write path; keeps the browser reads the SPA uses; extends D4. |
| S35 | Y4 | Subset rule on current and new role; peers with `employees.manage` are protected; courier = `{orders.manage, money.manage}`; row locks | Blocks escalation and sabotage; a courier handles cash. |
| S36 | O2 | `staff_invites` table | Needed for status, retry limits and the team list. |
| S37 | O2/S23 | `last_sign_in_at` from `auth_events` (`otp_login`, `password_login_ok`, `password_set`); index `(store_id, user_id, created_at DESC)` | Events exist [Code]; index makes the team list cheap. |
| S38 | O1 | Keep `role` in `POST /admin/users` (+ optional `store_role_id`); 403 bodies `missing_permission` / `owner_only` | Store UI and API deploy separately [Code: Vercel/Cloudflare vs Railway]; `owner_only` already exists [Code: `DL044` map, `orders.ts:229`]. |
| S39 | O7 | Env flag `RBAC_ROLE_EDITOR` controls only the role editor; enforcement always on | Owner can write `store_settings`, so a flag there would not control rollout. |
| S40 | O6 | Forward-only after F5; pilot stores first | Rolling back would widen custom roles to full sellers. |
| S41 | B1/Y5 | Limited capabilities = permission + business rule (§4.3) | No narrow keys; matches v1 §1.3 "limits are rules". |
| S42 | B2/Y5 | Inbox keys by permission (§10.3); events feed owner only | Consistent with S29; feed contains owner-level signals. |
| S43 | Y1, Y2, O10 | `has_my_permission` definer + caller-only; `has_permission` service only; DB checks only on actor parameters; drop price trigger after F4; `get_team_access` RPC | Repo hardening rule; `auth.uid()` is NULL in API writes [Code]. |
| S44 | Y3 | Single registry + `COMMENT 'perm:'` + CI checks + lint | Code already drifted after v1 [Code: #497, #498]. |
| S45 | O4 | Server rejects open permission sets (422); UI closes the set | Silent server fixes would diverge from what the owner saw. |
| S46 | A4 (v1 §7.2) | Team members with a password cannot sign in with a code only | Closes the password-less shortcut flagged in `password-sign-in-notes.md` item 9. |
| S47 | Y5 | Order export, owner's order notes, order notification log stay owner-only in v1 | Today owner-only [Code]; PII bulk export and private notes; [Assumption BA-5]. |
| S48 | Y5 | One customer's debt limit stays owner-only | It is a money-risk setting like the counter settings (§4.4); [Assumption BA-4]. |
| S49 | Perf | No permission cache; no JWT claims | Several API instances; T6 needs immediate effect; repo rule "no caching" [Code: AGENTS.md]. |
| S50 | Templates | 7 templates of §5.1 (Seller per S31; Cashier and Order desk trimmed to stay within Seller where possible; Marketer gets `reviews.moderate`; Manager gets `customers.view`) | Templates must be closed and useful; owner edits copies anyway. |
| S51 | A2 | `source_template_key` `ON DELETE SET NULL`; key rename procedure §6.2 | Template removal never blocked. |
| S52 | A3 | `orders.delivery_fee` checked on `set_order_delivery_fee` and `set_order_status_with_fee`; UI explains that an order without a fee cannot move on without it | Both functions exist [Code]; today's rule kept. |

<a id="s16-4"></a>
### 16.4 Business assumptions to confirm (decided conservatively)
| # | Assumption | If the owner disagrees |
|---|---|---|
| BA-1 | Sellers will see Receipts, Suppliers, Categories and Reviews screens (rights they already have on the server; design note says ✓) | Remove `reviews.moderate` / limit `stock.manage` in the store's Seller copy, or change the Seller template before F1 |
| BA-2 | No WhatsApp approval requests in v1; in-app only | Separate story; the notification switch exists in the design note |
| BA-3 | No four-eyes rule: an approver may approve a request created before they got the key | Add `approved_by <> created_by` checks |
| BA-4 | Per-customer debt limit stays owner-only | Map `PATCH /admin/counter/customers/:id/limit` to `discounts.override` |
| BA-5 | Order export, owner notes, order notification log stay owner-only | Map to `orders.view` / `orders.manage` |
| BA-6 | Manager template excludes `money.out` and `employees.manage` | Owner adds them to a copy |
| BA-7 | Default role name "Satıcı" | Rename in the role editor |
| BA-8 | Courier changes need `orders.manage` + `money.manage` (§11.2-6) | Owner-only couriers, or `employees.manage` alone |
| BA-9 | Inbox badges for Sellers now include pending orders and reviews | Hide via permission mapping in §10.3 |

---

<a id="s17"></a>
## 17. Risks
| Risk | Impact | Mitigation |
|---|---|---|
| A route, RPC or policy keeps a role-name check and drifts from the registry | High | T1 in CI, pgTAP policy guard, lint (§9.1) |
| Escalation through `employees.manage` | High | §11 in DB and API, T4 |
| Browser reads break for a permission the policy forgot | Medium | Appendix C covers every SPA read (§3.4); T3 RLS cases; F4 before F5 |
| UI and API versions differ during rollout | Medium | `role` kept in bodies (S38); `/admin/me` fallback (§9.5) |
| `has_my_permission` in RLS evaluated per row | Medium | `(SELECT …)` initplan form; review `EXPLAIN` on `orders` list |
| Sellers surprised by newly visible screens (BA-1) | Low | Release note; owner can trim the Seller copy |
| `docs` size limit (350 KB) | Low | Archive this spec when F6 merges |

---

<a id="s18"></a>
## 18. Verified facts vs hypotheses; items the developer must confirm

<a id="s18-1"></a>
### 18.1 Verified in code at `f882ddb4`
Route guards and counts (script over `artifacts/api-server/src/routes`); all inline `userRole` branches; the 72 functions and their grants; all permissive policies and table grants (from `supabase/schema.snapshot.txt`); the SPA's direct reads and the absence of SPA writes; `set_user_role` body; triggers on `users`; `users` column grants; pending statuses and columns (`counter_sales.status`, `customer_returns.status`, `courier_handovers.status`, `cash_closes.needs_owner`); `auth_events` event names; `user_passwords`; `trg_guard_store_api_write` behaviour (no JWT → pass-through, so migrations and backfill are not blocked); `stores` table; existing error map in `db-error.ts`; NAV modules and seller paths.

<a id="s18-2"></a>
### 18.2 Hypotheses (need a test)
- H1: Revoking browser writes on the 13 catalog/stock tables breaks nothing (no client writes found by search; confirm with E2E of product, category and receipt screens as owner).
- H2: `has_my_permission` in the `orders` list policy keeps the order list fast (initplan); confirm with `EXPLAIN ANALYZE` on a store with ~10k orders.
- H3: Old API + R1 works unchanged (trigger only adds a column value); confirm with T8 on a branch database.
- H4: PostgREST picks up the new 4-argument `set_user_role` after schema reload with named arguments; confirm in integration.

<a id="s18-3"></a>
### 18.3 Not confirmed — check before coding
- Exact columns of `GET /admin/users` customer rows beyond `id, phone, full_name, role, created_at` [Code] — no new customer fields are added here.
- The route path of `POST /admin/assembly-batches/:id/${path}` is built at runtime (close/cancel) [Code: `gift-box-batches.ts`]; list the concrete paths in the registry.
- Whether any storefront (customer) screen writes `store_settings` from the browser before it is closed in a follow-up (not in this scope).

---

<a id="appa"></a>
## Appendix A — Route → permission registry (229 routes)

Generated from `artifacts/api-server/src/routes` at `f882ddb4` (script: every `router.<method>("<path>", …guards…)`; alias `owner = [requireStaffOrAdmin, ownerOnly]` in `admin/bank.ts` resolved). Guard today: `admin` = `requireAdmin`, `staff` = `requireStaffOrAdmin`, `owner` = `requireStaffOrAdmin, ownerOnly`.
Notation: `a|b` any of · `a+b` all of · `OWNER` owner only (§4.4) · `TEAM` any team member. Field-level and outcome rules inside a route are in §4.3 and §9.2.
Check: Seller set `{stock.view, stock.manage, counter.view, counter.manage, orders.view, orders.manage, reviews.moderate}` satisfies every `staff` row and no `admin`/`owner` row.

| # | Route | File | Guard today | Permission after (§6.1 notation) |
|---|---|---|---|---|
| 1 | `GET /admin/bank` | `admin/bank.ts` | owner | `money.view` |
| 2 | `POST /admin/bank/start` | `admin/bank.ts` | owner | `money.manage` |
| 3 | `PUT /admin/bank/settings` | `admin/bank.ts` | owner | `OWNER` |
| 4 | `POST /admin/bank/payouts` | `admin/bank.ts` | owner | `money.manage` |
| 5 | `POST /admin/bank/payouts/:id/reverse` | `admin/bank.ts` | owner | `money.out` |
| 6 | `POST /admin/bank/movements` | `admin/bank.ts` | owner | `money.manage` |
| 7 | `POST /admin/bank/movements/:id/reverse` | `admin/bank.ts` | owner | `money.out` |
| 8 | `POST /admin/bank/checks` | `admin/bank.ts` | owner | `money.manage` |
| 9 | `GET /admin/banners` | `admin/banners.ts` | admin | `storefront.view` |
| 10 | `POST /admin/banners` | `admin/banners.ts` | admin | `storefront.manage` |
| 11 | `PATCH /admin/banners/:id` | `admin/banners.ts` | admin | `storefront.manage` |
| 12 | `DELETE /admin/banners/:id` | `admin/banners.ts` | admin | `storefront.manage` |
| 13 | `GET /admin/barcodes/lookup` | `admin/barcodes.ts` | admin | `products.view` |
| 14 | `POST /admin/barcodes/generate` | `admin/barcodes.ts` | admin | `products.manage` |
| 15 | `POST /admin/variants/:id/barcode/generate` | `admin/barcodes.ts` | admin | `products.manage` |
| 16 | `POST /admin/barcodes/labels` | `admin/barcodes.ts` | admin | `products.manage` |
| 17 | `GET /admin/brands` | `admin/brands-management.ts` | admin | `products.view` |
| 18 | `POST /admin/brands` | `admin/brands-management.ts` | admin | `products.manage` |
| 19 | `PATCH /admin/brands/reorder` | `admin/brands-management.ts` | admin | `products.manage` |
| 20 | `PATCH /admin/brands/:id` | `admin/brands-management.ts` | admin | `products.manage` |
| 21 | `DELETE /admin/brands/:id` | `admin/brands-management.ts` | admin | `products.manage` |
| 22 | `GET /admin/bundles` | `admin/bundles.ts` | owner | `products.view` |
| 23 | `POST /admin/bundles` | `admin/bundles.ts` | owner | `products.manage` |
| 24 | `PUT /admin/bundles/:id` | `admin/bundles.ts` | owner | `products.manage` |
| 25 | `DELETE /admin/bundles/:id` | `admin/bundles.ts` | owner | `products.manage` |
| 26 | `GET /admin/cash/box` | `admin/cash-box.ts` | staff | `counter.view` |
| 27 | `GET /admin/cash/people` | `admin/cash-box.ts` | staff | `counter.view` |
| 28 | `POST /admin/cash/start` | `admin/cash-box.ts` | owner | `money.manage` |
| 29 | `POST /admin/cash/counts` | `admin/cash-box.ts` | staff | `counter.manage` |
| 30 | `POST /admin/cash/closes` | `admin/cash-box.ts` | staff | `counter.manage` |
| 31 | `GET /admin/cash/closes` | `admin/cash-box.ts` | owner | `money.view` |
| 32 | `POST /admin/cash/closes/:id/approve` | `admin/cash-box.ts` | owner | `money.manage` |
| 33 | `GET /admin/cash/movements` | `admin/cash-movements.ts` | owner | `money.view` |
| 34 | `POST /admin/cash/movements` | `admin/cash-movements.ts` | staff | `counter.manage` |
| 35 | `POST /admin/cash/movements/:id/reverse` | `admin/cash-movements.ts` | owner | `money.out` |
| 36 | `POST /admin/categories` | `admin/categories.ts` | staff | `products.manage|stock.manage` |
| 37 | `PUT /admin/categories/reorder` | `admin/categories.ts` | staff | `products.manage|stock.manage` |
| 38 | `PATCH /admin/categories/:id` | `admin/categories.ts` | staff | `products.manage|stock.manage` |
| 39 | `DELETE /admin/categories/:id` | `admin/categories.ts` | admin | `products.manage` |
| 40 | `GET /admin/comments` | `admin/comments.ts` | staff | `reviews.moderate` |
| 41 | `PATCH /admin/comments/:id` | `admin/comments.ts` | staff | `reviews.moderate` |
| 42 | `DELETE /admin/comments/:id` | `admin/comments.ts` | admin | `reviews.moderate+storefront.manage` |
| 43 | `GET /admin/counter/customers` | `admin/counter-customers.ts` | staff | `counter.view` |
| 44 | `POST /admin/counter/customers` | `admin/counter-customers.ts` | staff | `counter.manage` |
| 45 | `GET /admin/counter/customers/:id` | `admin/counter-customers.ts` | staff | `counter.view` |
| 46 | `PATCH /admin/counter/customers/:id/limit` | `admin/counter-customers.ts` | owner | `OWNER` |
| 47 | `POST /admin/counter/customers/:id/repayments` | `admin/counter-customers.ts` | staff | `counter.manage` |
| 48 | `POST /admin/counter/customers/:id/write-offs` | `admin/counter-customers.ts` | owner | `money.out` |
| 49 | `POST /admin/counter/debt-entries/:id/reverse` | `admin/counter-customers.ts` | owner | `money.out` |
| 50 | `GET /admin/counter/debts` | `admin/counter-customers.ts` | staff | `counter.view` |
| 51 | `GET /admin/counter/lookup` | `admin/counter-lookup.ts` | staff | `counter.view` |
| 52 | `GET /admin/counter/bundles` | `admin/counter-lookup.ts` | staff | `counter.view` |
| 53 | `POST /admin/counter/sales` | `admin/counter-sales.ts` | staff | `counter.manage` |
| 54 | `GET /admin/counter/sales` | `admin/counter-sales.ts` | staff | `counter.view` |
| 55 | `GET /admin/counter/sales/:id` | `admin/counter-sales.ts` | staff | `counter.view` |
| 56 | `POST /admin/counter/sales/:id/void` | `admin/counter-sales.ts` | owner | `refunds.approve` |
| 57 | `POST /admin/counter/sales/:id/withdraw` | `admin/counter-sales.ts` | staff | `counter.manage` |
| 58 | `POST /admin/counter/sales/:id/post-pending` | `admin/counter-sales.ts` | owner | `discounts.override` |
| 59 | `GET /admin/counter/flagged` | `admin/counter-sales.ts` | owner | `money.view` |
| 60 | `GET /admin/counter/settings` | `admin/counter-settings.ts` | staff | `counter.view` |
| 61 | `PUT /admin/counter/settings` | `admin/counter-settings.ts` | owner | `OWNER` |
| 62 | `GET /admin/coupons` | `admin/coupons.ts` | admin | `coupons.view` |
| 63 | `POST /admin/coupons` | `admin/coupons.ts` | admin | `coupons.manage` |
| 64 | `PATCH /admin/coupons/:id` | `admin/coupons.ts` | admin | `coupons.manage` |
| 65 | `DELETE /admin/coupons/:id` | `admin/coupons.ts` | admin | `coupons.manage` |
| 66 | `GET /admin/couriers/cash` | `admin/courier-handovers.ts` | staff | `counter.view` |
| 67 | `GET /admin/couriers/:id/orders-to-settle` | `admin/courier-handovers.ts` | staff | `counter.view` |
| 68 | `POST /admin/couriers/:id/debt-write-offs` | `admin/courier-handovers.ts` | owner | `money.out` |
| 69 | `GET /admin/courier-handovers` | `admin/courier-handovers.ts` | owner | `money.view` |
| 70 | `POST /admin/courier-handovers` | `admin/courier-handovers.ts` | staff | `counter.manage` |
| 71 | `POST /admin/courier-handovers/:id/confirm` | `admin/courier-handovers.ts` | owner | `money.manage` |
| 72 | `POST /admin/courier-handovers/:id/reopen` | `admin/courier-handovers.ts` | owner | `money.manage` |
| 73 | `GET /admin/couriers/:id/orders` | `admin/courier-reassign.ts` | staff | `orders.view` |
| 74 | `POST /admin/couriers/:id/reassign` | `admin/courier-reassign.ts` | staff | `orders.manage` |
| 75 | `GET /admin/courier-units` | `admin/courier-units.ts` | staff | `orders.view` |
| 76 | `POST /admin/orders/:id/courier-units/receive` | `admin/courier-units.ts` | staff | `orders.manage` |
| 77 | `POST /admin/orders/:id/courier-units/not-returned` | `admin/courier-units.ts` | owner | `money.manage` |
| 78 | `POST /admin/orders/:id/courier-units/waive` | `admin/courier-units.ts` | owner | `money.out` |
| 79 | `GET /admin/dashboard/summary` | `admin/dashboard.ts` | admin | `money.view` |
| 80 | `GET /admin/delivery-methods` | `admin/delivery-methods.ts` | staff | `orders.view|counter.view` |
| 81 | `POST /admin/delivery-methods` | `admin/delivery-methods.ts` | owner | `OWNER` |
| 82 | `POST /admin/delivery-methods/preset` | `admin/delivery-methods.ts` | owner | `OWNER` |
| 83 | `PATCH /admin/delivery-methods/:id` | `admin/delivery-methods.ts` | owner | `OWNER` |
| 84 | `DELETE /admin/delivery-methods/:id` | `admin/delivery-methods.ts` | owner | `OWNER` |
| 85 | `GET /admin/preparing-step` | `admin/delivery-steps.ts` | staff | `orders.view` |
| 86 | `GET /admin/domain` | `admin/domain.ts` | admin | `OWNER` |
| 87 | `POST /admin/domain` | `admin/domain.ts` | admin | `OWNER` |
| 88 | `POST /admin/domain/check` | `admin/domain.ts` | admin | `OWNER` |
| 89 | `DELETE /admin/domain` | `admin/domain.ts` | admin | `OWNER` |
| 90 | `POST /admin/gift-boxes/:id/batches` | `admin/gift-box-batches.ts` | owner | `stock.adjust` |
| 91 | `POST /admin/assembly-batches/:id/confirm` | `admin/gift-box-batches.ts` | staff | `stock.manage` |
| 92 | `POST /admin/assembly-batches/:id/damage` | `admin/gift-box-batches.ts` | staff | `stock.manage` |
| 93 | `POST /admin/assembly-batches/:id/${path}` | `admin/gift-box-batches.ts` | owner | `stock.adjust` |
| 94 | `POST /admin/gift-boxes/:id/break` | `admin/gift-box-batches.ts` | owner | `stock.adjust` |
| 95 | `GET /admin/gift-boxes` | `admin/gift-boxes.ts` | staff | `stock.view` |
| 96 | `POST /admin/gift-boxes` | `admin/gift-boxes.ts` | owner | `products.manage` |
| 97 | `GET /admin/gift-boxes/:id` | `admin/gift-boxes.ts` | staff | `stock.view` |
| 98 | `PUT /admin/gift-boxes/:id` | `admin/gift-boxes.ts` | owner | `products.manage` |
| 99 | `GET /admin/inbox/count` | `admin/inbox.ts` | staff | `TEAM` |
| 100 | `GET /admin/inbox` | `admin/inbox.ts` | staff | `TEAM` |
| 101 | `POST /admin/inbox/seen` | `admin/inbox.ts` | staff | `TEAM` |
| 102 | `GET /admin/inventory/signals/summary` | `admin/inventory-signals.ts` | staff | `stock.view` |
| 103 | `GET /admin/inventory/signals/low-stock` | `admin/inventory-signals.ts` | staff | `stock.view` |
| 104 | `GET /admin/inventory/signals/dead-stock` | `admin/inventory-signals.ts` | staff | `stock.view` |
| 105 | `GET /admin/inventory/signals/reorder` | `admin/inventory-signals.ts` | admin | `stock.adjust` |
| 106 | `GET /admin/inventory/availability` | `admin/inventory-signals.ts` | staff | `stock.view` |
| 107 | `POST /admin/location-link` | `admin/location-link.ts` | staff | `orders.manage` |
| 108 | `GET /admin/reports/losses` | `admin/loss-report.ts` | admin | `money.view` |
| 109 | `POST /admin/orders/manual` | `admin/manual-orders.ts` | staff | `orders.manage` |
| 110 | `GET /admin/money/summary` | `admin/money.ts` | owner | `money.view` |
| 111 | `GET /admin/money/activity` | `admin/money.ts` | owner | `money.view` |
| 112 | `POST /admin/expenses` | `admin/money.ts` | staff | `counter.manage|money.out` |
| 113 | `POST /admin/expenses/:id/reverse` | `admin/money.ts` | owner | `money.out` |
| 114 | `GET /admin/onboarding` | `admin/onboarding.ts` | admin | `OWNER` |
| 115 | `PATCH /admin/orders/:id/address` | `admin/order-address.ts` | staff | `orders.manage` |
| 116 | `GET /admin/orders/:id/attempts` | `admin/order-attempts.ts` | staff | `orders.view` |
| 117 | `POST /admin/orders/:id/attempts` | `admin/order-attempts.ts` | staff | `orders.manage` |
| 118 | `POST /admin/orders/:id/redeliver` | `admin/order-attempts.ts` | staff | `orders.manage` |
| 119 | `POST /admin/orders/:id/failed-cancel` | `admin/order-attempts.ts` | owner | `orders.cancel` |
| 120 | `POST /admin/orders/:id/calls` | `admin/order-calls-transfers.ts` | staff | `orders.manage` |
| 121 | `POST /admin/orders/:id/transfers` | `admin/order-calls-transfers.ts` | staff | `orders.manage` |
| 122 | `POST /admin/orders/:id/transfers/:transferId/void` | `admin/order-calls-transfers.ts` | owner | `money.out` |
| 123 | `GET /admin/self-delivery` | `admin/order-carrier.ts` | staff | `orders.view` |
| 124 | `POST /admin/orders/:id/carrier` | `admin/order-carrier.ts` | staff | `orders.manage` |
| 125 | `POST /admin/orders/:id/self-delivered` | `admin/order-carrier.ts` | staff | `orders.manage` |
| 126 | `GET /admin/couriers` | `admin/order-courier.ts` | staff | `orders.view` |
| 127 | `POST /admin/orders/:id/courier` | `admin/order-courier.ts` | staff | `orders.manage` |
| 128 | `PATCH /admin/orders/:id` | `admin/order-edit.ts` | staff | `orders.manage` |
| 129 | `POST /admin/orders/:id/handoff` | `admin/order-handoff.ts` | staff | `orders.manage` |
| 130 | `GET /admin/orders/export` | `admin/orders.ts` | admin | `OWNER` |
| 131 | `GET /admin/orders/aged-holds` | `admin/orders.ts` | staff | `orders.view` |
| 132 | `PATCH /admin/orders/:id/status` | `admin/orders.ts` | staff | `orders.manage` |
| 133 | `PATCH /admin/orders/:id/notes` | `admin/orders.ts` | admin | `OWNER` |
| 134 | `GET /admin/orders/:id/notifications` | `admin/orders.ts` | admin | `OWNER` |
| 135 | `GET /admin/plan` | `admin/plan.ts` | admin | `OWNER` |
| 136 | `POST /admin/plan/choose` | `admin/plan.ts` | admin | `OWNER` |
| 137 | `POST /admin/plan/invoices/:id/paid` | `admin/plan.ts` | admin | `OWNER` |
| 138 | `PATCH /admin/products/bulk-flag` | `admin/products-bulk.ts` | admin | `products.manage` |
| 139 | `DELETE /admin/products/bulk` | `admin/products-bulk.ts` | admin | `products.manage` |
| 140 | `POST /admin/products` | `admin/products-create.ts` | admin | `products.manage` |
| 141 | `POST /admin/products/:id/duplicate` | `admin/products-duplicate.ts` | admin | `products.manage` |
| 142 | `POST /admin/products/import` | `admin/products-import.ts` | admin | `products.manage` |
| 143 | `GET /admin/products` | `admin/products-list.ts` | admin | `products.view` |
| 144 | `PATCH /admin/products/:id/price` | `admin/products-pricing.ts` | admin | `products.manage` |
| 145 | `PATCH /admin/products/:id/stock` | `admin/products-pricing.ts` | admin | `stock.adjust` |
| 146 | `POST /admin/upload` | `admin/products-upload.ts` | admin | `products.manage` |
| 147 | `PATCH /admin/products/:id` | `admin/products-write.ts` | admin | `products.manage` |
| 148 | `DELETE /admin/products/:id` | `admin/products-write.ts` | admin | `products.manage` |
| 149 | `POST /admin/receipts/:id/lines` | `admin/receipt-lines.ts` | staff | `stock.manage` |
| 150 | `PATCH /admin/receipts/:id/lines/:lineId` | `admin/receipt-lines.ts` | staff | `stock.manage` |
| 151 | `DELETE /admin/receipts/:id/lines/:lineId` | `admin/receipt-lines.ts` | staff | `stock.manage` |
| 152 | `GET /admin/receipts/:id` | `admin/receipts-detail.ts` | staff | `stock.view` |
| 153 | `GET /admin/receipts` | `admin/receipts-list.ts` | staff | `stock.view` |
| 154 | `POST /admin/receipts` | `admin/receipts-list.ts` | staff | `stock.manage` |
| 155 | `POST /admin/receipts/:id/post` | `admin/receipts-post.ts` | staff | `stock.manage` |
| 156 | `POST /admin/receipts/:id/reverse` | `admin/receipts-post.ts` | admin | `stock.adjust` |
| 157 | `PATCH /admin/receipts/:id` | `admin/receipts-update.ts` | staff | `stock.manage` |
| 158 | `DELETE /admin/receipts/:id` | `admin/receipts-update.ts` | staff | `stock.manage` |
| 159 | `GET /admin/reservations/aged` | `admin/reservations-aged-create.ts` | owner | `refunds.approve` |
| 160 | `POST /admin/reservations` | `admin/reservations-aged-create.ts` | staff | `orders.manage|counter.manage` |
| 161 | `GET /admin/reservations` | `admin/reservations-list.ts` | staff | `orders.view|counter.view` |
| 162 | `POST /admin/reservations/:id/payment` | `admin/reservations-payment-fulfil.ts` | staff | `orders.manage|counter.manage` |
| 163 | `POST /admin/reservations/:id/fulfil` | `admin/reservations-payment-fulfil.ts` | staff | `orders.manage|counter.manage` |
| 164 | `POST /admin/reservations/:id/release` | `admin/reservations-release-price.ts` | owner | `refunds.approve` |
| 165 | `PATCH /admin/reservations/:id/price` | `admin/reservations-release-price.ts` | owner | `discounts.override` |
| 166 | `GET /admin/returns/source` | `admin/returns.ts` | staff | `orders.manage|counter.manage` |
| 167 | `POST /admin/returns/preview` | `admin/returns.ts` | staff | `orders.manage|counter.manage` |
| 168 | `POST /admin/returns` | `admin/returns.ts` | staff | `orders.manage|counter.manage` |
| 169 | `GET /admin/returns` | `admin/returns.ts` | staff | `orders.view|counter.view` |
| 170 | `GET /admin/returns/:id` | `admin/returns.ts` | staff | `orders.view|counter.view` |
| 171 | `POST /admin/returns/:id/exchange` | `admin/returns.ts` | staff | `orders.manage|counter.manage` |
| 172 | `POST /admin/returns/:id/approve` | `admin/returns.ts` | owner | `refunds.approve` |
| 173 | `POST /admin/returns/:id/reject` | `admin/returns.ts` | owner | `refunds.approve` |
| 174 | `GET /admin/settings` | `admin/settings.ts` | admin | `OWNER` |
| 175 | `PATCH /admin/settings` | `admin/settings.ts` | admin | `OWNER` |
| 176 | `POST /admin/stocktakes/:id/lines` | `admin/stocktake-lines.ts` | staff | `stock.manage` |
| 177 | `PATCH /admin/stocktakes/:id/lines/:lineId` | `admin/stocktake-lines.ts` | staff | `stock.manage` |
| 178 | `DELETE /admin/stocktakes/:id/lines/:lineId` | `admin/stocktake-lines.ts` | staff | `stock.manage` |
| 179 | `GET /admin/stocktakes` | `admin/stocktakes-crud.ts` | staff | `stock.view` |
| 180 | `POST /admin/stocktakes` | `admin/stocktakes-crud.ts` | staff | `stock.manage` |
| 181 | `GET /admin/stocktakes/:id` | `admin/stocktakes-crud.ts` | staff | `stock.view` |
| 182 | `POST /admin/stocktakes/:id/opening-costs` | `admin/stocktakes-post.ts` | admin | `stock.adjust+money.view` |
| 183 | `POST /admin/stocktakes/:id/post` | `admin/stocktakes-post.ts` | admin | `stock.adjust` |
| 184 | `GET /admin/stocktakes/:id/uncounted` | `admin/stocktakes-post.ts` | admin | `stock.adjust` |
| 185 | `GET /admin/stocktakes/:id/variance` | `admin/stocktakes-resolve.ts` | admin | `stock.adjust` |
| 186 | `POST /admin/stocktakes/:id/resolve` | `admin/stocktakes-resolve.ts` | admin | `stock.adjust` |
| 187 | `PATCH /admin/stocktakes/:id` | `admin/stocktakes-update.ts` | staff | `stock.manage` |
| 188 | `DELETE /admin/stocktakes/:id` | `admin/stocktakes-update.ts` | admin | `stock.adjust` |
| 189 | `GET /admin/suppliers` | `admin/suppliers.ts` | staff | `stock.view` |
| 190 | `GET /admin/suppliers/:id` | `admin/suppliers.ts` | staff | `stock.view` |
| 191 | `POST /admin/suppliers` | `admin/suppliers.ts` | staff | `stock.manage` |
| 192 | `PATCH /admin/suppliers/:id` | `admin/suppliers.ts` | staff | `stock.manage` |
| 193 | `DELETE /admin/suppliers/:id` | `admin/suppliers.ts` | admin | `stock.adjust` |
| 194 | `GET /admin/trial` | `admin/trial.ts` | admin | `OWNER` |
| 195 | `GET /admin/usage` | `admin/usage.ts` | admin | `OWNER` |
| 196 | `POST /admin/users/:id/reset-password` | `admin/user-passwords.ts` | admin | `OWNER` |
| 197 | `GET /admin/users` | `admin/users.ts` | admin | `employees.view (role=team) / customers.view (customers)` |
| 198 | `POST /admin/users` | `admin/users.ts` | admin | `employees.manage` |
| 199 | `PATCH /admin/users/:id/role` | `admin/users.ts` | admin | `employees.manage` |
| 200 | `GET /admin/settings/whatsapp` | `admin/whatsapp-settings.ts` | admin | `OWNER` |
| 201 | `PUT /admin/settings/whatsapp` | `admin/whatsapp-settings.ts` | admin | `OWNER` |
| 202 | `DELETE /admin/settings/whatsapp` | `admin/whatsapp-settings.ts` | admin | `OWNER` |
| 203 | `POST /admin/settings/whatsapp/test` | `admin/whatsapp-settings.ts` | admin | `OWNER` |
| 204 | `GET /admin/whatsapp/status` | `admin/whatsapp.ts` | admin | `OWNER` |
| 205 | `POST /admin/whatsapp/test` | `admin/whatsapp.ts` | admin | `OWNER` |
| 206 | `POST /admin/notifications/:id/retry` | `admin/whatsapp.ts` | admin | `OWNER` |
| 207 | `GET /inventory/scan/:barcode` | `inventory-scan.ts` | staff | `stock.view|counter.view` |
| 208 | `POST /admin/stock/adjust` | `inventory-stock-adjust.ts` | owner | `stock.adjust` |
| 209 | `PATCH /admin/variants/:id` | `inventory-variant-update.ts` | staff | `products.manage|stock.manage` |
| 210 | `GET /admin/variants/:id/movements` | `inventory-variants.ts` | staff | `stock.view` |
| 211 | `GET /admin/products/:id/variants` | `inventory-variants.ts` | staff | `stock.view|products.view` |
| 212 | `POST /admin/products/:id/variants` | `inventory-variants.ts` | staff | `products.manage|stock.manage` |
| 213 | `GET /admin/pages` | `pages-admin-read-create.ts` | admin | `storefront.view` |
| 214 | `GET /admin/pages/:id` | `pages-admin-read-create.ts` | admin | `storefront.view` |
| 215 | `POST /admin/pages` | `pages-admin-read-create.ts` | admin | `storefront.manage` |
| 216 | `PATCH /admin/pages/:id` | `pages-admin-write.ts` | admin | `storefront.manage` |
| 217 | `DELETE /admin/pages/:id` | `pages-admin-write.ts` | admin | `storefront.manage` |
| 218 | `PUT /admin/pages/:id/translations/:locale` | `pages-translations.ts` | admin | `storefront.manage` |
| 219 | `GET /platform/notifications` | `platform/notifications-proxy.ts` | admin | `OWNER` |
| 220 | `GET /admin/products/:id/images` | `product-images-crud.ts` | admin | `products.view` |
| 221 | `POST /admin/products/:id/images` | `product-images-crud.ts` | admin | `products.manage` |
| 222 | `PATCH /admin/products/:id/images/reorder` | `product-images-manage.ts` | admin | `products.manage` |
| 223 | `DELETE /admin/products/:id/images/:imageId` | `product-images-manage.ts` | admin | `products.manage` |
| 224 | `POST /admin/products/:id/images/search` | `product-images-search.ts` | admin | `products.manage` |
| 225 | `POST /admin/products/:id/images/barcode` | `product-images-search.ts` | admin | `products.manage` |
| 226 | `POST /admin/products/:id/images/upload` | `product-images-upload.ts` | admin | `products.manage` |
| 227 | `PATCH /site-settings` | `site-settings.ts` | admin | `OWNER` |
| 228 | `POST /site-settings/upload/logo` | `site-settings.ts` | admin | `OWNER` |
| 229 | `POST /site-settings/upload/favicon` | `site-settings.ts` | admin | `OWNER` |

<a id="appb"></a>
## Appendix B — DB functions with role branches (72)

From `supabase/schema.snapshot.txt` at `f882ddb4`. "Exec" = roles with EXECUTE [Code]. Action: **perm** = replace the role check with `require_permission`/`has_permission` on the actor parameter; **outcome** = role-based result becomes permission-based; **keep** = eligibility/system rule, unchanged (lint allowlist); **drop** / **replace** as stated. Each **perm**/**outcome** function gets `COMMENT ON FUNCTION … IS 'perm:<expr>'`.

| # | Function | Exec | Today | Action → after |
|---|---|---|---|---|
| 1 | `approve_cash_close` | service_role | `v_role IS DISTINCT FROM 'admin'` | perm → `money.manage` |
| 2 | `approve_customer_return` | store_api, service_role | actor `role = 'admin'` | perm → `refunds.approve` |
| 3 | `assert_row_in_store` | store_api, service_role | DB role (JWT), not user role | keep |
| 4 | `assert_rows_in_store` | store_api, service_role | DB role | keep |
| 5 | `assign_order_carrier` | store_api, service_role | carrier must be courier/staff/admin; staff/admin only with self-delivery | keep (eligibility); API requires `orders.manage` |
| 6 | `assign_order_courier` | store_api, service_role | target must be courier | keep |
| 7 | `bank_state` | service_role | `money_role(['admin'])` | perm → `money.view` |
| 8 | `break_gift_boxes` | service_role | actor admin | perm → `stock.adjust` |
| 9 | `cancel_failed_delivery` | store_api, service_role | actor admin | perm → `orders.cancel` |
| 10 | `cancel_order` | store_api, service_role | actor admin | perm → `orders.cancel` |
| 11 | `cash_box_role` | (internal) | helper, `ST120` | replace by `require_permission`; drop in F3 |
| 12 | `cash_box_state` | service_role | `cash_box_role(['admin','staff'])`; staff → blind | perm → `counter.view`; outcome: full totals only with `money.view` |
| 13 | `change_order_address` | store_api, service_role | admin/staff; after dispatch admin only (`OR015`); history label owner/staff | perm → `orders.manage`; outcome: after dispatch needs `orders.cancel`; label stays by role |
| 14 | `close_cash_box` | service_role | admin/staff; staff diff > 5 → `needs_owner` | perm → `counter.manage`; outcome: `needs_owner` unless `money.manage`; `p_taken_by` eligibility keep |
| 15 | `confirm_assembly` | service_role | actor admin/staff | perm → `stock.manage` |
| 16 | `confirm_courier_handover` | service_role | `cash_box_role(['admin'])` | perm → `money.manage` |
| 17 | `control_plane.detach_platform_admin_from_stores` | — | platform | keep |
| 18 | `correct_variant_cost` | store_api, service_role | actor admin | perm → `products.manage+money.view` |
| 19 | `courier_cash_debts` | service_role | who owes (courier or staff carrier) | keep |
| 20 | `courier_orders_to_settle` | service_role | `cash_box_role(['admin','staff'])` | perm → `counter.view` |
| 21 | `create_customer_return` | store_api, service_role | admin → `posted`, staff → `needs_owner` | perm → `orders.manage|counter.manage`; outcome: `posted` iff `refunds.approve` |
| 22 | `damage_assembly_part` | service_role | actor admin/staff | perm → `stock.manage` |
| 23 | `end_assembly_batch` | service_role | actor admin | perm → `stock.adjust` |
| 24 | `ensure_an_admin_remains` | trigger | system | keep |
| 25 | `guard_order_courier` | trigger | eligibility | keep |
| 26 | `guard_pickup_payment` | trigger | eligibility (owner as carrier) | keep |
| 27 | `handle_new_user` | trigger | system | keep |
| 28 | `is_admin` | authenticated, anon, service_role | owner check for RLS | keep (owner-only policies) |
| 29 | `is_store_admin` | all | owner check | keep |
| 30 | `lock_courier_line` | internal | `p_owner_only` → actor admin | replace parameter by `p_permission text` (`money.manage` for not-returned, `money.out` for waive) |
| 31 | `money_activity` | service_role | `money_role(['admin'])` | perm → `money.view` |
| 32 | `money_role` | internal | helper, `ST170` | replace by `require_permission`; drop in F3 |
| 33 | `money_summary` | service_role | `money_role(['admin'])` | perm → `money.view` |
| 34 | `plan_assembly_batch` | service_role | actor admin; assignee admin/staff | perm → `stock.adjust`; assignee eligibility keep |
| 35 | `post_counter_sale` | store_api, service_role | non-admin: `ST093`, `ST083`, discount/below-cost/debt reasons | perm → `counter.manage`; outcome: limits skipped iff `discounts.override` |
| 36 | `post_return_by_exchange` | store_api, service_role | staff: own return and own new sale (`ST181`) | perm → `orders.manage|counter.manage`; outcome: others' returns iff `refunds.approve` |
| 37 | `preview_customer_return` | store_api, service_role | `waits_for_owner = role <> 'admin'` | perm → `orders.manage|counter.manage`; outcome: `waits_for_owner = NOT refunds.approve` |
| 38 | `reassign_courier_orders` | store_api, service_role | admin/staff; on the way admin only (`DL044`); target eligibility | perm → `orders.manage`; outcome: on the way needs `orders.cancel`; target eligibility keep |
| 39 | `record_bank_check` | service_role | `money_role(['admin'])` | perm → `money.manage` |
| 40 | `record_bank_movement` | service_role | `money_role(['admin'])` | perm → `money.manage` |
| 41 | `record_bank_payout` | service_role | `money_role(['admin'])` | perm → `money.manage` |
| 42 | `record_cash_count` | service_role | `cash_box_role(['admin','staff'])` | perm → `counter.manage` |
| 43 | `record_cash_movement` | service_role | `cash_box_role(['admin','staff'])` | perm → `counter.manage` |
| 44 | `record_counter_debt_entry` | service_role | admin/staff; `write_off` admin only | perm → `counter.manage`; `write_off` needs `money.out` |
| 45 | `record_courier_handover` | service_role | admin → `confirmed`, staff → `waiting_owner` | perm → `counter.manage`; outcome: `confirmed` iff `money.manage` |
| 46 | `record_delivery_attempt` | store_api, service_role | courier branch; else admin/staff | keep courier branch; perm → `orders.manage` |
| 47 | `record_expense` | service_role | admin/staff; staff cash today only (`ST170`) | perm → `counter.manage|money.out`; outcome: rule lifted iff `money.out` |
| 48 | `redeliver_order` | store_api, service_role | admin/staff; beyond max admin only | perm → `orders.manage`; beyond max needs `orders.cancel` |
| 49 | `reject_customer_return` | store_api, service_role | actor admin | perm → `refunds.approve` |
| 50 | `reopen_courier_handover` | service_role | `cash_box_role(['admin'])` | perm → `money.manage` |
| 51 | `reverse_bank_movement` | service_role | `money_role(['admin'])` | perm → `money.out` |
| 52 | `reverse_bank_payout` | service_role | `money_role(['admin'])` | perm → `money.out` |
| 53 | `reverse_cash_movement` | service_role | `cash_box_role(['admin'])` | perm → `money.out` |
| 54 | `reverse_counter_debt_entry` | service_role | actor admin | perm → `money.out` |
| 55 | `reverse_expense` | service_role | `money_role(['admin'])` | perm → `money.out` |
| 56 | `reverse_goods_receipt` | store_api, service_role | actor admin | perm → `stock.adjust` |
| 57 | `save_gift_box` | service_role | actor admin | perm → `products.manage` |
| 58 | `self_delivery_enabled` | service_role | store has no courier | keep |
| 59 | `set_bank_commission` | service_role | `money_role(['admin'])` | keep owner-only (settings, §4.4): `users.role = 'admin'` |
| 60 | `set_order_status` | store_api, service_role | shipped → cancel admin only (`DL044`); history label | outcome: needs `orders.cancel`; label keep |
| 61 | `set_pickup_order_delivered` | store_api, service_role | `cash_box_role(['admin','staff'])` | perm → `orders.manage` |
| 62 | `set_self_delivered` | store_api, service_role | `cash_box_role(['admin','staff'])`; owner-as-carrier rule | perm → `orders.manage`; carrier rule keep |
| 63 | `set_user_role` | store_api, service_role | owner protections | changed signature (§8.3); protections keep |
| 64 | `start_bank` | service_role | `money_role(['admin'])` | perm → `money.manage` |
| 65 | `start_cash_box` | service_role | `cash_box_role(['admin'])` | perm → `money.manage` |
| 66 | `trg_counter_box_line_check` | trigger | sale's cashier not admin → box line check | outcome: skip iff `has_permission(cashier, 'discounts.override')` |
| 67 | `trg_enforce_staff_plan_limit` | trigger | seat count | keep |
| 68 | `trg_guard_staff_price_update` | trigger (`auth.uid()`) | staff cannot change price | **drop** with trigger `product_variants_guard_price` after R4 (§9.3) |
| 69 | `trg_guard_store_api_write` | trigger | DB role | keep |
| 70 | `trg_reservation_box_price_check` | trigger | creator not admin → no price below list | outcome: skip iff `has_permission(NEW.created_by, 'discounts.override')` |
| 71 | `trg_users_courier_left` | trigger | courier/staff leaving | keep |
| 72 | `write_off_courier_debt` | service_role | `cash_box_role(['admin'])` | perm → `money.out` |

Also update: `set_order_delivery_fee`, `set_order_status_with_fee` → add `require_permission(p_actor, ARRAY['orders.delivery_fee'])` (S52). Today they have no role branch [Code: not matched by the role scan]; the fee rule lives only in the API.

<a id="appc"></a>
## Appendix C — RLS policy changes (migration R4)

From `supabase/schema.snapshot.txt` at `f882ddb4`. Every permissive policy that names `staff` (36), plus the owner write policies on tables whose browser writes are closed. "Write" policies whose grants are already revoked (TR-1/TR-2) are dropped as dead code.

| # | Table | Policy today | Cmd | Action | New policy (`USING`) |
|---|---|---|---|---|---|
| 1 | `categories` | Categories: public read (visible OR admin/staff) | SELECT | replace | `private.category_is_visible(id) OR has('products.view') OR has('stock.view')` |
| 2 | `customer_returns` | CustomerReturns: admin and own staff read | SELECT | replace | `has('refunds.approve') OR (created_by = auth.uid() AND (has('orders.view') OR has('counter.view')))` |
| 3 | `delivery_method_cities` | staff and admin read | SELECT | replace | `has('orders.view') OR has('counter.view')` |
| 4 | `delivery_methods` | staff and admin read | SELECT | replace | `has('orders.view') OR has('counter.view')` |
| 5–7 | `goods_receipt_lines` | staff draft delete / insert / update | D/I/U | drop (grants already revoked) | — |
| 8 | `goods_receipt_lines` | staff/admin read | SELECT | replace | `has('stock.view')` |
| 9–11 | `goods_receipts` | staff draft delete / insert / update | D/I/U | drop | — |
| 12 | `goods_receipts` | staff/admin read | SELECT | replace | `has('stock.view')` |
| 13 | `order_address_changes` | staff and admin read | SELECT | replace | `has('orders.view')` |
| 14 | `order_calls` | staff and admin read | SELECT | replace | `has('orders.view')` |
| 15 | `order_items` | staff read | SELECT | replace | `has('orders.view')` (customer "own via order" and "admin read" unchanged) |
| 16 | `order_status_history` | staff and admin read | SELECT | replace | `has('orders.view')` |
| 17 | `order_transfers` | staff and admin read | SELECT | replace | `has('orders.view')` |
| 18 | `orders` | staff read | SELECT | replace | `has('orders.view')` ("own", "admin read" unchanged) |
| 19 | `product_option_types` | admin/staff write | ALL | drop-write (public read stays) | — |
| 20 | `product_option_values` | admin/staff write | ALL | drop-write | — |
| 21 | `reservations` | staff insert | INSERT | drop (grant revoked) | — |
| 22 | `reservations` | staff/admin read | SELECT | replace | `has('orders.view') OR has('counter.view')` |
| 23 | `stock_movements` | staff/admin read (`TO public`) | SELECT | replace (`TO authenticated`) | `has('stock.view')` |
| 24–26 | `stocktake_lines` | staff draft delete own / insert / update own | D/I/U | drop | — |
| 27 | `stocktake_lines` | staff/admin read | SELECT | replace | `has('stock.view')` |
| 28–29 | `stocktakes` | staff draft insert / update | I/U | drop | — |
| 30 | `stocktakes` | staff/admin read | SELECT | replace | `has('stock.view')` |
| 31 | `suppliers` | staff insert | INSERT | drop-write | — |
| 32 | `suppliers` | staff/admin read | SELECT | replace | `has('stock.view')` |
| 33–34 | `variant_barcodes` | staff insert / staff update | I/U | drop-write | — |
| 35 | `variant_barcodes` | staff/admin read | SELECT | replace | `has('stock.view') OR has('products.view')` |
| 36 | `variant_option_values` | admin/staff write | ALL | drop-write | — |
| 37 | `suppliers` | Suppliers: admin write | ALL | drop-write (grants revoked) | — |
| 38 | `variant_barcodes` | variant_barcodes: admin write | ALL | drop-write | — |
| 39–47 | `categories`, `category_translations`, `product_categories`, `product_images`, `product_specs`, `product_translations`, `product_variants`, `products` (and `ProductSpecs: admin write`) | "… admin write" | ALL | drop-write (grants revoked, §9.4 step 1); public/admin read policies unchanged | — |

`has('x')` = `(SELECT public.has_my_permission('x'))`. All new policies are `TO authenticated` unless stated. The remaining owner-only read policies (`is_admin()` or role `admin`, on money, bank, cash, counter, assembly, stocktake detail, audit and similar tables) are **unchanged**: the API serves employees through the service role, and the owner keeps any direct reads.

<a id="appd"></a>
## Appendix D — Files referenced (commit `f882ddb4`)
- API: `artifacts/api-server/src/middlewares/requireAdmin.ts`, `requireStaffOrAdmin.ts`, `verifyBearerUser.ts`; `lib/supabase.ts`, `lib/store-db.ts`, `lib/store-scope.ts`, `lib/store-rpc.ts`, `lib/db-error.ts`, `lib/inbox.ts`, `lib/inbox-queries.ts`, `lib/auth-security.ts`, `lib/observability.ts`, `lib/platform/store-export-tables.ts`, `lib/platform/purge-store.ts`, `lib/platform/provision-steps.ts`; `routes/admin/*.ts` (84 files), `routes/inventory-*.ts`, `routes/pages-*.ts`, `routes/product-images-*.ts`, `routes/site-settings.ts`, `routes/auth.ts`, `routes/auth-password.ts`, `routes/bootstrap.ts`.
- Store UI: `artifacts/store/src/pages/admin/admin-layout/modules.ts`, `nav.ts`, `useAdminSession.ts`; `pages/admin/AdminLayout.tsx`, `CashBoxPage.tsx`, `MoneyPage.tsx`; `lib/hooks/useAdminRole.ts`; `lib/queries/admin-reads.ts`, `order-desk.ts`, `orders.ts`; `components/admin/AddStaffModal.tsx`, `ProductVariantManager.tsx`, `NewReceiptModal.tsx`, `SupplierModal.tsx`, `money/ExpenseForm.tsx`, `cash/CashMovementForm.tsx`.
- DB: `supabase/schema.snapshot.txt` (functions, policies, grants, triggers, columns); `supabase/migrations/20261219150000_customer_addresses.sql`, `20261208100000_rls_store_id_initplan.sql`, `20261208000000_add_store_isolation_helper.sql`, `20261217100100_s16_rpc_store_asserts.sql`, `20261213190100_set_user_role_one_owner.sql`; `supabase/tests/client_writes_closed.test.sql`, `function_hardening.test.sql`.
- Contracts and docs: `lib/api-spec/openapi.yaml`, `lib/api-zod/src/generated/api.ts` (`CreateStaffUserBody`, `UpdateUserRoleBody`), `lib/common/src/index.ts`; `AGENTS.md`; `docs/design-notes/roles-and-permissions.md`, `docs/rules/01-stores-and-accounts.md`.
- Satio project files: `satio/rbac-texniki-sened-2026-12-20.md` (v1), `satio/rbac-sened-muhendis-audit-2026-12-20.md`, `satio/isci-idareetme-audit-2026-12-20.md`, `satio/repo-analiz-2026-12-20.md`.
