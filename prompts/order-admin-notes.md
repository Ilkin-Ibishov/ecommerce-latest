# Order admin notes: saved, and private to admins

Branch `fix/order-admin-notes` is checked out. Read `AGENTS.md`, `supabase/AGENTS.md`,
`artifacts/api-server/AGENTS.md`, `artifacts/store/AGENTS.md` and the approved design
`docs/design-notes/order-admin-notes.md`. This prompt is binding where it is more exact than the design.

If a name below is not in the file that defines it, or a check conflicts with this prompt, stop on that
item and say so in your final message. Never write code that hides text from a check.

## Rules for this run
- No MCP tools. No `supabase`, `docker` or `psql` command, no database, local or hosted.
- Do not push, switch branches, stash, amend or rebase. No sub-agents. Read no `.env` file or secret.
- Change only the five files named below. **Do not edit or generate
  `artifacts/supabase-types/src/database.types.ts`** (design §1.6; its README forbids hand edits) **or
  `supabase/schema.snapshot.txt`**. The reviewer generates both after your run from the local rebuilt
  database; run no generator yourself. Write no notes file; the reviewer writes it.
- No `as any`, `@ts-ignore`, `@ts-expect-error`, `.skip(` or new dependency. Delete no test.
- One commit per item, `<type>(<scope>): <what>`, each ending with one trailer naming your model.

## 1. Migration: new file `supabase/migrations/20261202100000_order_admin_notes.sql`
One concern, lower-case SQL like `20261130080000_guard_variant_on_hand_insert.sql`, no `IF [NOT] EXISTS`.
A header comment says why this is a table and not a column on `orders` (the policy `"Orders: own"`).
- `create table public.order_admin_notes (order_id uuid primary key references public.orders(id) on delete
  cascade, notes text not null, updated_at timestamptz not null default now());`
- `enable row level security`; one policy `"OrderAdminNotes: admin all"`, `for all to authenticated
  using (public.is_admin()) with check (public.is_admin())`.
- `revoke all on table public.order_admin_notes from public, anon, authenticated;` then
  `grant select, insert, update, delete on table public.order_admin_notes to authenticated;`.
  `authenticated` is in the revoke on purpose (design §1.2): Supabase's default privileges would
  otherwise leave it `TRUNCATE`, which RLS does not filter.

## 2. Route: `artifacts/api-server/src/routes/admin/orders.ts`, lines 229-238
Current: `router.patch("/admin/orders/:id/notes", requireAdmin, async (req, res) => {` reads
`req.body.notes` with `typeof`, runs `(ctx.admin as any).from("orders").update({ admin_notes: ... })`
without checking the error, calls `writeAudit` and returns `{ success: true }`. Replace the handler body:
- `: Promise<void>`; validate with a local `z.object({ notes: z.string() })` and `.safeParse()` (400).
- `ctx.admin.from("orders").select("id").eq("id", rawId).maybeSingle()`: error → 500 `{ error: message }`;
  no row → 404 `{ error: "not_found" }`.
- `const notes = parsed.data.notes.trim()`. Empty → `.from("order_admin_notes").delete().eq("order_id",
  rawId)`; otherwise `.upsert({ order_id: rawId, notes, updated_at: new Date().toISOString() },
  { onConflict: "order_id" })`. Error → 500 `{ error: message }`, and no audit entry.
- Only after success: the existing `writeAudit` call, `details: { admin_notes: notes.slice(0, 100) }`,
  then `res.json({ success: true })`. Send, then `return;` on its own line. No cast on `ctx.admin`.

## 3. Page: `artifacts/store/src/pages/admin/OrderDetailPage.tsx`
- Line 94: add `, order_admin_notes(notes)` to the select string. Line 104: current
  `setAdminNotes(data?.admin_notes ?? "");` → read `data?.order_admin_notes?.notes`, default `""`.
- Lines 171-180, `handleSaveNotes`: shape it like `handleSaveFee` above it: `setError("")`, `try`, check
  `res.ok`. Only when OK set `notesSaved`. Not OK → `setError(t("Admin.Common.error"))`; thrown →
  `setError(t("Admin.Common.networkError"))`. `setNotesSaving(false)` on every path. Both keys exist in
  `az.ts`, `en.ts` and `ru.ts`; add no key. Run `npx -y modern-web-guidance@latest search "form save
  error feedback"` once first, and report whether it returned anything relevant.

## 4. Tests (two new files)
- `supabase/tests/order_admin_notes.test.sql`: copy the fixture and role switching of
  `supabase/tests/schema_security.test.sql` (admin `...a1`, customer `...a2`), plus, as postgres, one
  `public.orders` row owned by `a2` (`user_id, customer_name, customer_phone, delivery_address,
  subtotal_azn, total_azn`). Assert: RLS is on; `authenticated` has no `TRUNCATE` and `anon` no
  `SELECT` (`has_table_privilege`); as anon a select throws `42501`; the admin inserts, reads, updates and
  deletes a note; with a note present, the customer sees 0 rows and an insert throws `42501`; as
  postgres, deleting the order removes its note. `begin` ... `rollback`, exact `plan(n)`.
- `artifacts/api-server/tests/order-admin-notes-handler.test.ts`: follow
  `tests/sec003-admin-coupons-handler.test.ts` (mocked `requireAdmin` with a recorder `req.admin`, real
  router on an ephemeral port), and also `vi.mock("../src/lib/audit")`. Four tests: a note is upserted
  trimmed and audited (200); a blank note deletes the row and is audited (200); an unknown order gives
  404 with no write and no audit; a failed upsert gives 500 and `writeAudit` is not called.

## Definition of done
`pnpm run typecheck`, `pnpm test:unit` and `pnpm run audit:invariants` pass, **except** typecheck errors
that say `order_admin_notes` is not in the `Database` type: the types are regenerated after your run.
Do not cast or edit types to silence them; quote each one in your final message. List every other
command you ran with its real output.
