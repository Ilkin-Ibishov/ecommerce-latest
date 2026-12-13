# Design note: S2, roles in the database

Spec: `docs/archive/tasks/s2-roles.md`. Rules: §1 and `docs/design-notes/roles-and-permissions.md`.

## What changes
1. **Migration `…_users_role_courier.sql`**: `users_role_check` allows `courier`. Only the constraint changes, so it
   applies to an empty database and to one with rows (every existing value stays valid).
2. **Migration `…_set_user_role_one_owner.sql`**: `set_user_role` (latest body:
   `20261208160000_audit_log_store_from_row.sql`) keeps its signature, invoker rights and grants, and adds:
   - a role must be `customer`, `staff`, `courier` or `admin` (ST045 otherwise, before the CHECK fires);
   - an owner's role never changes here (ST043); the platform owner changes an owner by hand (§1 owner lock-out);
   - `admin` is refused while another user of the same store is `admin` (ST044), under
     `pg_advisory_xact_lock(hashtext('users.owner:' || store))`, so two parallel promotions cannot both pass.
   Existing rows are untouched: a store that already holds two admins keeps them; it just cannot gain a third.
3. **Couriers get no table access.** Every staff policy names `staff` or `admin` explicitly, so a courier matches
   none; `requireAdmin` and `requireStaffOrAdmin` already refuse any other role. pgTAP proves it.
4. **API**: `UserRole` gains `courier`; `CreateUserRequest.role` becomes `staff | courier`;
   `UpdateUserRoleRequest.role` becomes `customer | staff | courier`. `admin` is a 400 from the generated schema.
   The promote-to-admin quota checks in `routes/admin/users.ts` go, since that path no longer exists. ST043 and
   ST044 map to 403 `cannot_demote_admin` and 409 `store_has_owner`.
5. **Route-guard test** `tests/admin-route-guards.test.ts`: walks the admin, inventory and scan routers, reads each
   route's guard by middleware name (`requireAdmin`, `requireStaffOrAdmin`, `ownerOnly`) and compares it with a
   table of `owner` or `staff` per route, with the roles note row it follows. A new route without a row fails.
6. **Seller cost proof** `tests/s2-roles.integration.test.ts` (CI, real database): a seller reads the routes in
   criterion 8 and a deep key scan finds no cost, margin, profit or capital key; a courier gets 403.
7. **UI**: the role picker and the add-staff dialog offer seller and courier; a `Kuryer` badge; a courier screen in
   `AdminLayout` instead of the "not staff" screen. New keys in all three dictionaries.
8. **Own sales only** (criterion 11, §6 from PR #307): `GET /admin/counter/sales` and `/admin/counter/sales/:id`
   add `cashier_id = <seller>` when the caller is a seller; a sale of another cashier is 404, so its lines never
   load. Dashboard summary and margins are already `requireAdmin`; the guard table pins them.

## Why not more
- Renaming `admin`/`staff` would touch about 40 policies and every role check for no change in behaviour.
- A unique index for one owner would fail on test databases that already hold several admins.
- Widening seller rights (receipts, catalog, orders) is in the slices that build those screens (spec, out of scope);
  today's code is stricter than the rules there, never looser.

## Two questions
- *What breaks for a store with data?* Nothing: no row changes, and every existing role value stays valid.
- *What breaks for an empty store?* Nothing: the first owner is still accepted by bootstrap and provisioning.
