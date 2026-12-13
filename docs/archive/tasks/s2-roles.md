# Slice S2: roles in the database

Status: done (merged with the S2 PR)
Plan row: `docs/planning/v1-slices.md` S2. Depends on: S1.

## Purpose
The owner can add a courier as well as a seller, every role is checked by the database and by each admin route,
and a store keeps exactly one owner. Sellers keep their counter and stock work but never receive cost, margin or
stock value. Today the database knows only `admin`, `staff` and `customer`, the owner can promote anyone to a
second owner, and nothing proves that every admin route carries the right guard.

## Rules this slice builds
- §1 "Roles: owner (everything), seller (…), courier (own deliveries only). In code today `admin` = owner and
  `staff` = seller; courier is new."
- §1 roles note §1: "Owner … One per store." "A person has one role per store. The owner adds and removes staff
  and picks their role."
- §1 "A seller … never sees average cost or margin: cost fields are write-only for sellers" (stock audit Q3, gap #9).
- §1 owner-only list, and `docs/design-notes/roles-and-permissions.md` §2 for routes that exist today.
- §1 "Removing a staff member ends their sessions at once" (every admin request reads the role from the database).
- §1 roles note §5: every role change writes one audit row.
- §6 "Only the owner sees the money page … A seller sees only "Close the till" and their own sales" (PR #307).

## Acceptance criteria
1. Given a store user, when `set_user_role` sets them to `courier`, then their role is `courier` and one
   `change_user_role` audit row holds the old and new role.
2. Given a store that has an owner, when `set_user_role` makes another user of that store `admin`, then it fails
   with ST044 and nothing changes. Given a store with no owner, the first `admin` is accepted (bootstrap and
   provisioning keep working).
3. Given a store owner, when `set_user_role` gives the owner any other role, then it fails with ST043 and the owner
   stays owner.
4. Given a courier's or a seller's own token, when they read the five cost tables directly, then they get no rows;
   given a courier's token, when they read goods receipts, stock movements, reservations or stocktakes, then they
   get no rows.
5. Given a courier's token, when they call any admin route, then the answer is 403.
6. Given the admin routers, when the route-guard test lists every route, then each one's guard (owner only, or
   owner and seller) matches the table in the test, and a route with no row fails the test.
7. Given the owner, when they add a person by phone as `courier` (or change a role to `courier`), then the answer
   is 200 or 201; when the role sent is `admin`, then the answer is 400.
8. Given a seller, when they read receipts (list and detail), a receipt line, variants, movements, dead stock and
   counter sales, then no key in the JSON names a cost, margin, profit or capital value.
9. Given the owner's staff screen, when they pick a role, then the choices are seller, courier and customer, and a
   courier shows a "Kuryer" badge.
10. Given a courier who signs in to the admin, then they see the courier screen ("your deliveries will appear
    here" and sign out), not the "not staff" screen.
11. Given a seller, when they list till sales or open one, then they get only sales where they are the cashier;
    another cashier's sale answers 404. The owner still gets every sale. The money routes that exist today
    (dashboard summary, margins report) stay owner only in the route-guard table.

## Suggested approaches
- Keep the stored names `admin` and `staff` and add `courier`; renaming touches every policy, the JWT path and
  the UI for no behaviour change. Show the words owner, seller and courier in the UI.
- One owner in `set_user_role` (a per-store lock and two checks), not a unique index: test databases and older
  stores may already hold two admins, and a unique index would fail on them.
- The route-guard test can walk the routers' layer stacks the way `tests/admin-routes.test.ts` does and read the
  guard middleware by name.

## Out of scope
- Seller receipt screen, seller confirming receipts and the seller's write-only invoice cost: S3 (cost work).
- Seller product and category create or edit: S12. Orders for sellers, calls, courier assignment: S9 and S10.
- The courier's deliveries screen and courier actions: S10. Approvals on the phone: S6 and S7.
- Staff seat limits (sellers and couriers) and the owner's recovery phone: S15.
- The money page itself and the seller's "Close the till" screen: S8 and S7 (neither exists yet).

## Owner questions
- None. The roles, the one owner and cost visibility are D in §1. G1 and G4 sign-off: the owner delegated slice
  decisions and PR acceptance on 2026-12-13 ("qərarları özün ver, PR-ları məntiqlə qəbul et").
