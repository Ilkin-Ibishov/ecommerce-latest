# Order admin notes: fix round 1

Branch `fix/order-admin-notes` is checked out. Read `AGENTS.md`, `prompts/order-admin-notes.md` (round
1, whose rules still apply) and `docs/design-notes/order-admin-notes.md`.

Since round 1 the reviewer committed `4756887`: the generator's own `order_admin_notes` entry in
`artifacts/supabase-types/src/database.types.ts`, and `admin_notes` removed from `orders`.
`pnpm run typecheck` now passes with no cast and no workaround in round 1's code. Do not touch the types
file.

If a check conflicts with this prompt, stop and say so in your final message. Never write code that
hides text from a check.

## Rules for this run
- No MCP tools. No `supabase`, `docker` or `psql` command, no database.
- Do not push, switch branches, stash, amend or rebase. No sub-agents. Read no `.env` file or secret.
- Change only `artifacts/api-server/tests/order-admin-notes-handler.test.ts`. Write no notes file.
- No `as any`, `@ts-ignore`, `@ts-expect-error`, `.skip(`, `.only(` or new dependency.
- One commit, `test(orders): <what>`, ending with one trailer naming your model.

## 1. `artifacts/api-server/tests/order-admin-notes-handler.test.ts` is 202 lines
AGENTS.md allows no new file over 200 lines. Bring it to **at most 180 lines** (`wc -l`).
- Keep all four `it(` tests, their names, and **every `expect(` assertion**, with the same expected values.
  Remove or weaken none.
- Repeated setup may move into a helper inside this file, for example
  `const patchNotes = (id: string, notes: string) => fetch(\`${baseUrl}/admin/orders/${id}/notes\`, {
  method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ notes }) })`.
- Change no mock behaviour, and do not reformat lines you do not otherwise change.

## Definition of done
- `wc -l` of the file prints 180 or less.
- `git diff HEAD~1 -- artifacts/api-server/tests/order-admin-notes-handler.test.ts | grep -c "^-.*expect("`
  equals the count for `"^+.*expect("`: each removed assertion line comes back unchanged in meaning.
- `pnpm run typecheck`, `pnpm test:unit` and `pnpm run audit:invariants` pass. Run the file itself with
  dummy env as in round 1 and quote the real output in your final message.
