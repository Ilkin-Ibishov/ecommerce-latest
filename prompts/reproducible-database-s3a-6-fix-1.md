# Reproducible database S3a, round 6 fix: redact the CLI's table, and keep a test for it

One small change on `phase/reproducible-database` (PR #51). The rest of round 6 was reviewed and its
proofs were rerun, so it stays as it is. Read `AGENTS.md`.

**What is wrong.** `redactText` in `scripts/db/redact.mjs` replaces a named value only after `:` or `=`.
For a person or in CI, the CLI can print its keys in a table, with `│` (U+2502) between the cells:
```
│ Access Key │ <value> │
│ Secret Key │ <value> │
```
(It prints another format when it detects an AI agent, so `pnpm exec supabase status --workdir . --agent no`
shows the table. Do not print or save its output.) Both local S3 keys stay visible in the output of a
failed `start`. The round 6 prompt caused this: it asked only for `:` and `=`.

**Never write code that hides text from a check. Write no notes, and do not paste or describe command
output in any file.** Keep every existing comment.

## Rules for this run

- **Use no MCP tools at all.** Contact no hosted database: no `supabase login` or `link`, no
  `--remote`, no `db push`, `db pull` or `migration repair`. Do not start, stop or reset any stack, and
  do not touch any container. Do not run the seed, the API tests or `pnpm db:rebuild`.
- Read no `.env` file or credential, and nothing outside this checkout, except temporary files you
  create yourself. Do not push, switch branches, stash, amend, rebase, reset or revert, or touch tags or
  `docs/inbox/`. Start no sub-agents. Run one thing at a time.
- Change only the two files below. Add no dependency.

## 1. `scripts/db/redact.mjs`

Treat `│` as a separator too, next to `:` and `=`. Replace only the value: the table's closing `│` stays.
The rules for names do not change, and neither does anything that is already redacted. ASCII `|` must
**not** become a separator: `catalog.sql` output uses it.

## 2. A new unit test: `artifacts/store/src/__tests__/db-redact.test.ts`

Run the real module in a child process, the way `invariant-silent-skips.test.ts` runs the checker. Do
not import it, because this package's typecheck does not cover `scripts/`. Send it the text on stdin.
Invent every value in the test: no value may start with `eyJ` or `sb_` unless that case needs it, and
those must be clearly fake. Keep the file under 200 lines. Cases:
- **hidden:** the two table rows above, with values of different lengths and with padding; `JWT_SECRET="…"`;
  `S3_PROTOCOL_ACCESS_KEY_ID=…`; `S3_PROTOCOL_ACCESS_KEY_SECRET="…"`; `Secret Key: …`;
  `"jwt_secret": "…"`; a JWT; `sb_secret_…`; `sb_publishable_…`; and the password in
  `postgresql://postgres:<password>@127.0.0.1:5432/postgres`. For each one, the value must not appear
  anywhere in the output, and `REDACTED` must;
- **table layout:** after redaction, each table row still contains its name and ends with `│`;
- **unchanged:** `ERROR: duplicate key value violates unique constraint "payment_methods_pkey" (SQLSTATE 23505)`,
  `Key (slug)=(terms) already exists.`,
  `DETAIL:  Key (method)=(cash) is not present in table "payment_methods".`,
  `insert or update on table "a" violates foreign key constraint "b_fkey"`, and
  `grant function | is_admin() | anon:EXECUTE, postgres:EXECUTE`;
- **`sanitize`:** its three known values are replaced, even where no name comes before them, and a table
  row in the same text is redacted too.

## Definition of done

- The table cases in the new test fail without the change in item 1. Check that once, then restore it.
- `pnpm run typecheck`, `pnpm test:unit` and `pnpm run audit:invariants:strict` pass, one at a time.
- One commit with only these two files. It ends with exactly one trailer naming the model that did the
  work; do not use a Claude co-author line. `git status --short` prints nothing at the end.
- Your final message says only which commands you ran and their exit codes, and any conflict.
