# Reproducible database S3a: seed variants, round 2

A small follow-up on branch `claude/s3a-seed-38e009`. Nothing else. Read `AGENTS.md`,
`prompts/reproducible-database-s3a-seed.md` (round 1), `scripts/seed-test-data.ts` and
`docs/audits/reproducible-database-seed-notes.md`.

**Scope change.** The variant and the opening movement are now created for `test-product-1` only, not for
`test-product-2` or `test-product-3`. The tests use only `test-product-1`, and ledger rows on the shared
hosted test project cannot be deleted. This replaces "for each entry in `products`" in round 1.

If a check or a house rule conflicts with this prompt, or a name below is not in the file that defines
it, stop on that item and report it in the notes. **Never write code that hides text from a check.**

## Rules for this run

- **Use no MCP tools at all.** Contact no database, local or hosted, and **do not run the seed**. Do not
  use `supabase` or `docker` commands: another builder is using the local database.
- Read no `.env` file or credential, and nothing outside this checkout. Do not push, switch branches,
  stash, amend or rebase, or touch tags or `docs/inbox/`. Start no sub-agents.
- Change only `scripts/seed-test-data.ts`, `docs/audits/reproducible-database-seed-notes.md` and
  `artifacts/api-server/tests/orders.test.ts` (restore only, section 2). Do not run `docs:index`.
- Add no dependency, `as any`, `@ts-ignore` or new script.

## 1. `scripts/seed-test-data.ts`

1. Still upsert all three products and their translations, categories and coupons as now.
2. Run the variant and movement steps only for the product whose slug is `test-product-1`. Make the
   smallest clear change, for example looping over
   `products.filter((p) => p.slug === "test-product-1")`.
3. Replace the comment that starts "Steps 3 to 6 also finish" with **one** accurate comment, placed above
   the loop. It must say:
   - only `test-product-1` gets a variant and stock, because the tests use only it and ledger rows on
     the shared hosted test project cannot be deleted;
   - a variant with the seed's SKU, `on_hand` 0 and no movements gets the opening movement, which also
     finishes a run that stopped between the two inserts;
   - any other existing variant is left alone: another SKU is not the seed's, and for one with stock or
     movements, adding stock would count it again when CI reruns the seed.

   The old comment is wrong: it says an existing variant is left alone because the seed did not create
   it. A variant that the seed did create is also left alone once it has stock or movements.
4. Undo the renumbering of the existing section comments: translations is `// 2.`, categories `// 3.`,
   category_translations `// 4.`, product_categories `// 5.` and coupons `// 6.`, as at commit `735615c`.
   Label the new block `// 1b.` and remove the numbers from the step comments inside the loop.
5. Change no other behaviour. Keep every round 1 rule: check each `error` and throw, throw when `count`
   is `null`, skip when there are movements, never update, upsert or delete a variant or a movement,
   never write `on_hand` other than 0, leave `actor_id` out, and **write no `variant_costs`**.

## 2. `artifacts/api-server/tests/orders.test.ts`

Put the file back exactly as it was before round 1. Its comment that products 2 and 3 have no variant
stays true. For this one file you may run
`git checkout 735615c -- artifacts/api-server/tests/orders.test.ts`.
`git diff 735615c -- artifacts/api-server/tests/orders.test.ts` must then print nothing.

## 3. `docs/audits/reproducible-database-seed-notes.md`

Correct the notes so that they describe the final code:

- The steps run for `test-product-1` only, with the reason. Products 2 and 3 get no variant, so on a new
  database they cannot be sold.
- `orders.test.ts` ends up unchanged. Tests touched: "None". Say that round 1 edited a comment there and
  round 2 restored the file.
- Under *Deviations*, record the scope change from round 1.
- Fix the broken backticks in the line that introduces `seedSku`. The step that "Reads existing variants
  (`id, sku, on_hand`) for `p.id`" is wrong: `p` has no `id`. The code uses `productId`.
- In the section about the shared hosted project, say only what round 1 and this prompt say. Remove "The
  implementation satisfies this" and any other claim that behaviour on that project was shown. State
  plainly that an existing variant with the seed's SKU, `on_hand` 0 and no movements does get stock.
- Replace the command output with the real output of this round's runs.
- Keep **Blocked / Assumptions / Not verified**. Keep under *Not verified* that the seed was not run on
  any database, and that integration and E2E tests were not run. Do not say that CI proves any of this.

## Definition of done

- `pnpm run typecheck`, `pnpm test:unit` and `pnpm run audit:invariants:strict` pass.
- Two commits: the code and the restored test file, then the notes. Each ends with exactly one trailer
  naming the model that did the work; do not use a Claude co-author line.
- `git diff 735615c --stat` lists only `scripts/seed-test-data.ts`, the notes file and this prompt.
