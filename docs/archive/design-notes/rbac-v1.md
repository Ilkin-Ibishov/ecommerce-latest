# Design note: roles and permissions v1 (epic #544, issues #536 to #543)

Store roles for employees: the owner gives each employee a store role with exact permissions instead of today's
single fixed `staff` role. This note is the agreed design for epic #544; each phase (F0 to F6) is built in its own PR.

| | |
|---|---|
| **Status** | **Approved by the owner on 20 Dec 2026**, including the business assumptions BA-1 to BA-9 (below). The owner asked for the phases to be built continuously, one PR per issue, each reviewed and merged by the owner. |
| **Archived** | Moved to the archive in F6 (#543) once the phases were built. The current description is [`docs/design-notes/roles-and-permissions.md`](../../design-notes/roles-and-permissions.md). |
| **Code baseline** | `main` at commit `f882ddb4` (20 Dec 2026). |
| **Full specification** | [`docs/archive/design-notes/rbac-v1-full.md`](rbac-v1-full.md): every section, the decision register S1–S52, the 229-route registry (Appendix A), the DB function map (Appendix B) and the RLS policy map (Appendix C). Section numbers (§n) here and in the PRs refer to it. It is kept in the archive only because the non-archive docs budget (`pnpm run docs:size`, 350 KB) cannot hold it; this note carries the parts a reviewer needs. |
| **Where the maps live in code** | Routes: `artifacts/api-server/src/lib/route-permissions.ts` (F2). DB functions: `COMMENT ON FUNCTION … 'perm:…'` and `artifacts/api-server/src/lib/rpc-permissions.ts` (F3). Policies: `supabase/tests/rbac_policies.test.sql` (F4). |
| **Supersedes** | The permission table of `roles-and-permissions.md` §2 for employees once F5 ships; that note is updated in F6. |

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


### 2.2 Agreed design (from v1, still binding)
| # | Principle | Note in v2 |
|---|---|---|
| D1 | Role templates are **read-only**. The owner copies a template and edits the copy. | Unchanged. |
| D2 | Granularity is **module × {view, manage}** plus a few **sensitive actions**. No per-entity CRUD. | Unchanged; one view-only module (`customers`) and one module-less sensitive action (`reviews.moderate`) added (S30, S31). |
| D3 | `admin` (owner) and `courier` stay **system roles**; `staff` is replaced by store roles. The owner always has every permission and **can never be locked out**. | Unchanged. |
| D4 | Permissions are enforced in the **API** and hidden in the **UI**. Store isolation (restrictive RLS) is unchanged. One role per employee. | **Extended (S34):** permissions are also enforced in **RLS** for everything the browser can still read directly, and in **actor RPCs**. Store isolation is unchanged. |
| D5 | Employee sign-in is a **dependency** of this work. | Unchanged (§12). |


## 4. Permission catalog (24 keys) [Decision S29–S31, S41]

`requires` is a single parent and is enforced as a closed set (§8.1). A `manage` key always requires the same module's `view`.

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

### 4.4 Owner-only (not delegable in v1) [Decision S3, S47, S48]
These keep `requireAdmin` semantics (`owner_only`):
- Store settings, site settings, logo/favicon, domain, WhatsApp settings and notification retries, plan/usage/trial, onboarding, platform notifications.
- Counter settings (`PUT /admin/counter/settings`), delivery methods (write), bank commission (`PUT /admin/bank/settings`), one customer's debt limit (`PATCH /admin/counter/customers/:id/limit`) [Assumption BA-4].
- Creating, editing and deleting roles (S3); resetting an employee's password (`POST /admin/users/:id/reset-password`).
- Audit log, store export, order export (`GET /admin/orders/export`), owner's private order notes (`PATCH /admin/orders/:id/notes`, `order_admin_notes`), an order's notification log (`GET /admin/orders/:id/notifications`) [Assumption BA-5].
- The owner's activity feed in the inbox (events), §10.3.

---


## 5. Role templates and Seller parity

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

## 10. Approval flow for sensitive actions (resolves B2) [Decision S29]

### 10.1 Rule
1. A person **with** the approving permission performs the action **directly** (no pending state).
2. A person **without** it, but with the base permission, creates a **pending** request (the existing status names stay in the DB: `needs_owner`, `waiting_owner`).
3. **Anyone with the approving permission** sees pending requests of that type (list + inbox) and approves or rejects them. The owner always can.
4. The decision, the approver and the time are kept on the record (as today) and in `audit_log`.
5. A holder may approve a request they created before they were given the permission (no four-eyes rule in v1, [Assumption BA-3]).
6. Notifications: in-app only (inbox badge, list filter). WhatsApp approval messages are not implemented today and are not added (BA-2).
7. UI text says "Təsdiq gözləyir" / "Awaiting approval", never "owner".

This supersedes v1 §4.2/§4.3/§6.3 and S2.

### 10.2 State table
| Action | Base permission | Created as pending when the actor lacks… | Pending status [Code] | Who sees and approves | Approve / reject endpoints |
|---|---|---|---|---|---|
| Counter sale over a seller limit (discount, below cost, debt) | `counter.manage` | `discounts.override` | `counter_sales.status = 'needs_owner'` (`post_counter_sale`) | `discounts.override` (post); `refunds.approve` (void) | `POST /admin/counter/sales/:id/post-pending`; `POST /admin/counter/sales/:id/void`; creator: `…/withdraw` |
| Customer return / refund | `orders.manage` or `counter.manage` | `refunds.approve` | `customer_returns.status = 'needs_owner'` (`create_customer_return`) | `refunds.approve` | `POST /admin/returns/:id/approve`, `/reject` |
| Courier cash handover | `counter.manage` | `money.manage` | `courier_handovers.status = 'waiting_owner'` (`record_courier_handover`) | `money.manage` | `POST /admin/courier-handovers/:id/confirm`, `/reopen` |
| Cash close with difference > 5 AZN | `counter.manage` | `money.manage` | `cash_closes.needs_owner = true` (`close_cash_box`) | `money.manage` | `POST /admin/cash/closes/:id/approve` |
| Hard limits that **refuse** instead of waiting: above-list over setting (`ST083`), 0.00 line (`ST093`), reservation below list, status/address/redeliver/move on the way (`DL044`, `OR015`) | various | the key in §4.3 | — (refused) | holder acts directly | — |

DB functions change accordingly (Appendix B): `has_permission(actor, '<approving key>')` replaces `role = 'admin'` in each branch; approve functions call `require_permission(actor, ARRAY['<approving key>'])`.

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


## 11. Employee management rules and privilege escalation (resolves Y4) [Decision S3, S35]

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


## 13. API contract

All new or changed endpoints go into `lib/api-spec/openapi.yaml`; Zod and hooks are regenerated (`pnpm --filter @workspace/api-spec run codegen`) [Code: AGENTS.md]. Errors keep the house style `{ "error": "<snake_case>" }`.

### 13.1 Session
| Endpoint | Guard | Response |
|---|---|---|
| `GET /admin/me` | `requireTeam` | `{ role: "admin"|"staff", user_id, store_role: {id, name} | null, permissions: Permission[], features: { role_editor: boolean } }` |

### 13.2 Roles
| Endpoint | Guard | Body | Response / errors |
|---|---|---|---|
| `GET /admin/permissions` | `employees.view` | — | `[{ key, module, kind, requires, sort_order, label_key }]` |
| `GET /admin/role-templates` | `employees.view` | — | `[{ key, label_key, description_key, permissions[] }]` |
| `GET /admin/roles` | `employees.view` | — | `[{ id, name, description, source_template_key, is_default, permissions[], member_count, members: [{id, full_name}] }]` |
| `POST /admin/roles` | owner, flag `role_editor` | `{ name, description?, template_key }` **or** `{ name, description?, source_role_id }` | 201 `{ id }`; 409 `role_limit_reached`, 409 `role_name_taken`, 400 `invalid_source` |
| `PUT /admin/roles/:id` | owner, flag | `{ name, description?, permissions: Permission[] }` | 200 `{ added, removed, member_count }`; 422 `unknown_permission`, 422 `invalid_permission_set` (`missing: [{key, requires}]`), 409 `role_name_taken` |
| `DELETE /admin/roles/:id` | owner, flag | — | 204; 409 `role_is_default`; 409 `role_in_use` (`members: [{id, full_name}]`) |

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


## 14. Migration and rollout plan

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

### 14.2 Point of no return (O6) [Decision S40]
After F5 some stores have custom roles. Reverting F2–F4 would turn every `staff` back into a full seller (a Marketer would get till and orders). Therefore after F5 opens for a store: **forward fixes only**. F5 opens first for 2–3 pilot stores (flag allowlist), then for all.

### 14.3 Feature flag (O7) [Decision S39]
- API environment variable `RBAC_ROLE_EDITOR` = `off` | `all` | comma-separated store ids. Exposed as `features.role_editor` in `GET /admin/me`.
- It controls **only** the role editor (create/edit/delete roles; role picker shows only the default role when off). Permission **enforcement is always on** from F2 and does not depend on the flag.
- When off, `POST/PUT/DELETE /admin/roles` return 404 `feature_off`.
- Not stored in `store_settings`, because the owner can write that table today [Code: policy "Admin write store_settings"].

### 14.4 Project rules that apply [Code: `AGENTS.md`]
Design note under `docs/design-notes/` committed and reviewed before code (phase work); new files over 200 lines need a reason in the design note; `pnpm run docs:index`, `docs:size` (350 KB); "never invent a name" (schema-verifier); migrations never against production; every new table gets RLS and tenant policies.

---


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

