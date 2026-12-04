# Reproducible database S3a: seed variants through the stock ledger

One small, exact change on branch `claude/s3a-seed-38e009`. Nothing else. Read `AGENTS.md`,
`.claude/skills/inventory-domain/SKILL.md`, and part 5 of
`docs/audits/reproducible-database-notes.md`.

`scripts/seed-test-data.ts` writes `products.stock` but creates no variant. Stock lives on variants, so
on a new database no seeded product can be sold. CI also runs this seed against a **shared hosted test
project on every run**. It must be safe to run again: it must never add the same stock twice, and never
change a variant that was there before. There, `test-product-1` already has the variant `TST-001-V1`,
with movements and its own quantity.

If a check or a house rule conflicts with this prompt, or a name below is not in the file that defines
it, stop on that item and report it in the notes. **Never write code that hides text from a check.**

## Rules for this run

- **Use no MCP tools at all.** Contact no database, local or hosted, and **do not run the seed**. The
  reviewer runs it against a local database. Do not use `supabase` or `docker` commands: another
  builder is using the local database.
- Read no `.env` file or credential, and nothing outside this checkout. Do not push, switch branches,
  stash, amend or rebase, or touch tags or `docs/inbox/`. Start no sub-agents.
- Change only `scripts/seed-test-data.ts`, the comment in `artifacts/api-server/tests/orders.test.ts`
  named below, and the new notes file. Do not run `docs:index`. The reviewer does that after merging.
- Add no dependency, `as any`, `@ts-ignore` or new script.

## 1. `scripts/seed-test-data.ts`

After the products upsert and before the translations, do this for each entry in `products`, one at a
time. `seedSku` is `` `${p.sku}-V1` ``.

1. Read the product's variants (`id, sku, on_hand`) from `product_variants`.
2. If there are none, insert one: `product_id`, `sku: seedSku`, `price: p.price`, `on_hand: 0`,
   `unit_of_measure: "pcs"`, `is_default: true`. Read back the same three columns. If there are any,
   insert nothing.
3. From the variants read or inserted, find the one whose `sku` is `seedSku`. If there is none, go to the
   next product: its variants are not the seed's.
4. If its `on_hand` is not 0, go to the next product. PostgREST may return a numeric as a string, so
   compare `Number(...)`.
5. Count its `stock_movements` rows with `select("id", { count: "exact", head: true })`. If there are
   any, go to the next product, even though `on_hand` is 0: that variant has sold out, and adding stock
   would add it twice. If `count` is `null`, throw. Never treat an unknown count as 0.
6. Insert one `stock_movements` row: `variant_id`, `quantity_delta: p.stock`,
   `reason: "opening_balance"`, `reference_type: "manual"`, and a short `note` saying that the test seed
   wrote it. Leave `actor_id` out. The column is nullable, and no user runs the seed.

Steps 3 to 6 also finish a run that stopped between the two inserts. Say that in one comment, and say why
an existing variant is left alone. Check `error` after every call and throw, as the rest of the file
does. Never update, upsert or delete a variant or a movement. Never write `on_hand` other than the 0 in
step 2.

**Do not write `variant_costs`.** `no-direct-variant-costs-writes` forbids it here, and it is not needed.
A check on a local database showed that the movement sets `on_hand` without a cost row, and that the
shopper availability view then shows that stock.

Leave the `products` upsert as it is, including `stock`. Add the number of variants and opening
movements created to the final summary line.

## 2. `artifacts/api-server/tests/orders.test.ts`: the comment only

The comment above the `test-product-1` query says that `test-product-2/3` have no variant. After this
change, the seed gives them one. Change only that claim. Keep the reason for choosing one product by slug
(an unordered pick broke the setup on 2026-11-18) and the line about topping up stock. Change no code.

## Definition of done

- `pnpm run typecheck`, `pnpm test:unit` and `pnpm run audit:invariants:strict` pass.
- Two commits: the code and comment, then the notes. Each ends with exactly one trailer naming the model
  that did the work; do not use a Claude co-author line.
- New notes file `docs/audits/reproducible-database-seed-notes.md`, with the first heading
  `# Reproducible database: seed variants — notes`. Include what changed, every test touched by name
  (or "None"; say that the comment is in `orders.test.ts`), each deviation, the real command output, and
  **Blocked / Assumptions / Not verified**. Under *Not verified*, say that the seed was not run on any
  database, and that integration and E2E tests were not run. Do not say that CI proves any of this.
- Where the notes mention the hosted project, say only what this prompt says. Do not say it was checked.
