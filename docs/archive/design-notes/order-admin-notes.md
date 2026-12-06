# Design note: order admin notes that are saved and stay private

Status: approved by the orchestrator, 2026-12-02. The owner has delegated technical decisions. Not a
phase: a bug fix that needs one new table.

## 0. The problem (read in the code, 2026-12-02)

- `PATCH /admin/orders/:id/notes` (`artifacts/api-server/src/routes/admin/orders.ts`) writes
  `orders.admin_notes`. No migration, and not the baseline pulled from the test project, defines that
  column. The route ignores the write's error, writes an audit entry and returns `{ success: true }`.
- `artifacts/store/src/pages/admin/OrderDetailPage.tsx` reads `admin_notes` from
  `supabase.from("orders").select("*, ...")` in the browser, with the admin's own session. It shows
  "saved" without checking the response.
- The column cannot simply be added: the policy `"Orders: own"` lets every customer read their own
  `orders` rows, every column included, and `authenticated` is every signed-in shopper.

## 1. Decisions

1. **New table `public.order_admin_notes`:** `order_id uuid PRIMARY KEY REFERENCES public.orders(id)
   ON DELETE CASCADE`, `notes text NOT NULL`, `updated_at timestamptz NOT NULL DEFAULT now()`. One row
   per order at most. No `updated_by`: `writeAudit` already records who changed it.
2. **RLS enabled, one policy:** `FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK
   (public.is_admin())`. `is_admin()` is `role = 'admin'` on `public.users`, the same rule as
   `"Orders: admin all"`. **Grants:** `REVOKE ALL` from `PUBLIC`, `anon` and `authenticated`, then grant
   `SELECT, INSERT, UPDATE, DELETE` to `authenticated`, so that RLS decides. Supabase's default privileges
   give `authenticated` every privilege on a new table, `TRUNCATE` included, and RLS does not filter
   `TRUNCATE`. The same shape is used for `counter_sale_payments`. The API uses the service role.
6. **Types:** `artifacts/supabase-types/src/database.types.ts` is generated, never written by hand. It is
   regenerated from the local rebuilt database, after the migration, as its own commit. If the generator
   changes types this change does not explain, stop and report before going on.
   **Decided on 2026-12-02, after the stop:** a full run changes about 2,800 lines. It drops
   `product_specs`, which the code still uses but no migration creates, and `otp_codes`, which no code
   uses (it was renamed to `otp_requests` in `d401f80`), and adds
   unrelated tables and functions. That is its own task, not this fix. So this change copies **only the
   generator's own output** for this fix, unchanged, from that run: the `order_admin_notes` entry, and the
   removal of `admin_notes` from `orders`. No line is written by hand and no cast is added. The next full
   regeneration produces the same lines. Full regeneration is a separate follow-up.
3. **Route:** trim the note. If it is empty, delete the row; otherwise upsert on `order_id`. A missing
   order returns 404 (check it first, or map the foreign-key error `23503`). Any other database error
   returns 500. The audit entry is written only after a successful write. Remove the `as any` casts this
   route adds, if the client's type allows it.
4. **Page:** read the note by embedding `order_admin_notes(notes)` in the existing select (a one-to-one
   relation, so it gives an object or null). Show "saved" only when the response is OK; otherwise show an
   error with an existing locale key if one fits (skill `locale-key-add`).
5. **No data to move:** the baseline was pulled from the test project and has no `admin_notes` column,
   so no note was ever stored.

## 2. Ordinary flow, and which earlier decisions it meets

- **Ordinary flow:** an admin opens an order, types a note and saves. The row is upserted, an audit entry
  is written, and the page reloads the note through the embed. A customer reading their own order through
  `"Orders: own"` gets the order. If they ask for the embed, it is empty, because the policy shows them no
  row and the grant does not let `anon` read at all.
- **Staff provisioning** keeps orders admin-only (`docs/STATUS.md`, waiting-on-owner item 3). `is_admin()`
  excludes staff, so this agrees with it. If staff ever read orders, this policy must be decided again.
- **Broad baseline grants** (`TRUNCATE` to `anon`): the new table does not repeat them.
- **No tenant column:** `orders` has none, so this table has none (AGENTS.md: tenant-scoped like the
  tables around it).

## 3. Before this reaches `main`

The migration must be applied to the hosted test project first, with the owner's login and a new approval.
Until then, CI's E2E against that project would break the order page, because the embed names a table that
the project does not have. The PR is stacked on #51 and stays unmerged until #51 merges and this migration
is applied.

## 4. Tests

- pgTAP `supabase/tests/order_admin_notes.test.sql`: RLS on; `authenticated` has no `TRUNCATE`; `anon` cannot select (`42501`); a customer
  who owns the order sees 0 rows and cannot insert; an admin can insert, read, update and delete; deleting
  the order deletes the note.
- API: success, empty note (row deleted), unknown order (404), and a failed write that returns an error and
  writes no audit entry. Follow the existing test tiers and patterns.
