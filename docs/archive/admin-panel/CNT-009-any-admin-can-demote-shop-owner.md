# CNT-009: Any admin can demote every other admin, including the shop owner

Status: fixed
Severity: medium
Type: security
Area: Users / roles
Files: artifacts/api-server/src/routes/admin/users.ts:17-21, artifacts/api-server/src/routes/admin/users.ts:286-289, artifacts/api-server/src/routes/admin/users.ts:318-336, artifacts/store/src/components/admin/AddStaffModal.tsx:98-107, supabase/migrations/20261130061537_remote_schema.sql:2868-2908

## Problem
There are three roles (`customer`, `staff`, `admin`) and nothing marks the owner. `PATCH
/admin/users/:id/role` blocks only self-demotion and removing the last admin (ST040). Any admin can
demote any other admin to `customer`. And any admin can create new admins through "Add staff"
(`role: z.enum(["staff","admin"])`). So an admin added for day-to-day work (or a stolen admin session)
can demote the owner and lock them out of their own shop. The owner can be locked out by every other
admin.

## Evidence
```ts
// users.ts:286-289 — the only per-actor guard
if (rawId.toLowerCase() === ctx.user.id.toLowerCase() && newRole !== "admin") { ... "cannot_demote_self" }
// users.ts:318 — then set_user_role for any target, including other admins
```
`set_user_role` (remote_schema.sql:2868-2908) checks only that the user exists. The last-admin guard
is a separate trigger (ST040 at remote_schema.sql:1155).

## Impact
Account takeover of the business. The audit row shows who did it, but the owner can no longer read the
audit page.

## Fix
This needs a design decision (a design note, per AGENTS.md). The smallest option: forbid changing the
role of another `admin` through the API (admins can demote staff/customers only), so admin removal
becomes a deliberate owner/platform action. A larger option is an explicit owner flag. That would be a
new column, which no file defines today, so it must be designed first.

## Acceptance
- An admin calling `PATCH /admin/users/<other-admin-id>/role` with `customer` gets a 403 with a translated error.
- `admin-staff-management` tests cover the new rule.

## Resolution
Fixed 2026-12-06 in Round A (`0cc53bd`). Design decision: chose the smallest option — forbidding changing another `admin`'s role via the API rather than adding a new `is_owner` schema column. `PATCH /admin/users/:id/role` in `artifacts/api-server/src/routes/admin/users.ts` now returns `403 { error: "cannot_demote_admin" }` when `targetUser.role === "admin" && newRole !== "admin"`. Added `cannot_demote_admin` to `user-error-key.ts` and `az.ts`/`en.ts`/`ru.ts`, and disabled the role `<select>` for other admins in `UserRoleControl.tsx`. Covered by `artifacts/store/src/__tests__/admin-staff-management.test.ts`, `artifacts/store/src/__tests__/cnt-009-api-006-users-route.test.ts`, and `artifacts/api-server/tests/admin-users.test.ts`.
