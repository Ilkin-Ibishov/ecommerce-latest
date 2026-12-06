# SHL-016: The user's role is fetched separately by the layout, a hook and individual pages

Status: open
Severity: low
Type: design
Area: AdminLayout, `useAdminRole`, Reservations, Counter sales, Stocktakes, Reorder, Margins, Users
Files: artifacts/store/src/pages/admin/AdminLayout.tsx:149-176, artifacts/store/src/lib/hooks/useAdminRole.ts:11-53, artifacts/store/src/pages/admin/ReservationsPage.tsx:39, artifacts/store/src/pages/admin/CounterSalesPage.tsx:50, artifacts/store/src/pages/admin/AdminLayout.tsx:118-135

## Problem
`AdminLayout` already resolves `userRole`, but does not expose it. Pages re-derive it three
different ways: `useAdminRole()` (6 call sites), inline `supabase.from("users").select("role")`
(Reservations, Counter sales), and `auth.getUser()` (Users). Each costs an auth call plus a
`users` query on every mount, and none of them refresh on auth changes.

## Evidence
- `AdminLayout.tsx:162` — `from("users").select("role")` → `setUserRole` (local state only).
- `useAdminRole.ts:21-34` — the same two calls again; used 6 times (`grep "useAdminRole()"`).
- `ReservationsPage.tsx:39`, `CounterSalesPage.tsx:50` — inline copies of the same query.
- `AdminLayout.tsx:118-122` — the inbox count is also refetched on every `location` change plus
  every window `focus` (`:126-131`).

## Impact
Two to three extra round trips per page view and a brief flash where owner-only controls are
hidden until the page's own role query resolves; three code paths to keep in sync with the server
role rules.

## Fix
Provide `{ role, userId }` from `AdminLayout` through a small context (or a TanStack Query
`["admin-role"]` query, the client already has a `QueryClient`) and make `useAdminRole` read it;
delete the inline copies. Fetch the inbox count with a query that is invalidated by the
`admin-inbox-changed` event instead of on every navigation.

## Acceptance
- One `users?select=role` request per admin session load (network tab).
- `grep -rn 'select("role")' artifacts/store/src/pages/admin` returns only the provider.
