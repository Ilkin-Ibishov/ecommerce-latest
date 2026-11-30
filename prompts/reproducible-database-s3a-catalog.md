# Reproducible database S3a: list the missing kinds in `catalog.sql`

One small, exact change on branch `claude/s3a-catalog-77dfda`. Nothing else. Read `AGENTS.md`,
`scripts/db/catalog.sql`, and finding 4 in `docs/audits/reproducible-database-s3a-audit.md`.

`catalog.sql` lists a database's schema so that two databases can be compared. Its header says "equal
output means equal schema". That is false: the audit changed a database in eight ways without changing
the output. Add those kinds, and correct the claim.

If a check or a house rule conflicts with this prompt, or an item below turns out to be wrong, stop on
that item and report it in the notes. **Never write code that hides text from a check.**

## Rules for this run

- **Use no MCP tools at all.** Contact no hosted database: no `supabase` commands at all.
- **Another builder is using the local database.** Connect only through
  `docker exec -i supabase_db_ecommerce-latest psql -U postgres -d postgres`. Put every write inside
  `begin; … rollback;`, and keep each transaction short. Each probe may change **only objects it
  creates itself**. The probes marked † below are the only exceptions. Do not use pgTAP or
  `create extension`, and do not run `supabase test db`. Do not touch other containers.
- Read no `.env` file or credential, and nothing outside this checkout, except the temporary files you
  create yourself. Do not push, switch branches, stash, amend or rebase, or touch tags or
  `docs/inbox/`. Start no sub-agents.
- Change only `scripts/db/catalog.sql` and the new notes file. Do not run `docs:index`. The reviewer
  does that after merging. Keep `catalog.sql` under 200 lines, as one `set` and one read-only query.

## 1. Cover every schema that the platform does not manage

Add a first CTE, `schemas`, with every `pg_namespace` row except names that start with `pg_` and these:
`information_schema`, `auth`, `storage`, `realtime`, `_realtime`, `extensions`, `graphql`,
`graphql_public`, `vault`, `pgbouncer`, `pgsodium`, `pgsodium_masks`, `supabase_functions`,
`supabase_migrations`, `cron`, `net`. Match names that start with `pg_` with `!~ '^pg_'`, because in
`like` the `_` is a wildcard. The list covers what the platform creates, locally or hosted. The two
differ there, and the project's migrations do not manage it.

Use it in place of the `public`-only filters in `rels`, `fns` and the `enum` block. Names in `public`
must print exactly as they do now, and names in any other schema must start with `<schema>.`, so equal
names in two schemas stay distinct. Compute that once per CTE, not in every block. Keep the
`rls_auto_enable` exclusion for `public` only.

- The `policy` block must cover `schemas` and `storage`, and the `extension` block must cover `schemas`.
- `default privileges` must cover role `postgres` in `schemas`, and also its defaults that apply to
  every schema (`defaclnamespace = 0`). Keep the current name for `public` rows, and add the schema name,
  or `all schemas`, to the others.

## 2. Add the missing kinds

Use fully qualified catalog names, like the rest of the file. Give every new row a deterministic order
inside `string_agg`, with `collate "C"`.
- `schema`: one row per schema in `schemas`, with its owner. Its grants go through the existing `acls`
  CTE as `grant schema`, with `acldefault('n', nspowner)` for a null ACL.
- `rule`: each `pg_rewrite` row on `rels` except `_RETURN`, with `pg_get_ruledef` and `ev_enabled`.
- `domain`: type, `not null`, default, and its constraints (`pg_get_constraintdef`, ordered by name).
- `event trigger`: event, function, tags, owner and `evtenabled`. Leave out one only when its owner is
  `supabase_admin`: the platform creates those. `ensure_rls` on the hosted project is a known difference
  and must be able to appear, so do not filter by name or by function.
- `publication`: owner, `puballtables`, the four published operations and `pubviaroot`, except for
  `supabase_realtime_messages_publication`, which the platform manages. Add one `publication table` row
  for each table of those publications in `pg_publication_tables`, with its columns and row filter. A
  publication can also include a whole schema, so list its schemas (`pg_publication_namespace`) as
  `publication schema`.
- Replica identity: add ` replica=` and `relreplident` to the existing `table` rows. If the value is
  `i`, also print the name of the index that has `indisreplident`.

## 3. Correct the claim

Rewrite the header so it says that equal output means no difference **in the kinds listed below**, not an
equal schema. Name what is left out, including: everything in the excluded schemas apart from storage
policies and buckets, role attributes and memberships, aggregates, composite and range types, operators,
statistics objects, foreign servers, extensions installed in an excluded schema, and table data. Keep the
existing notes on `search_path`, CR, column order and `rls_auto_enable`. Say that event triggers owned by
`supabase_admin` are left out.

## Proofs

Save the output of the old and the new query on the unchanged local database in the operating system's
temporary directory, and diff them. Only the added rows and ` replica=` on `table` rows may differ.
Record the summary by `kind`. Run the new query twice; the output must be identical.

For each probe, run the SQL and then the whole catalog query in **one** `begin; … rollback;`. Diff its
output against the unchanged output. Record the probe, the number of changed lines, and one changed line.
Run the same probes with the **old** query (`git show f16321c:scripts/db/catalog.sql`). Except for the
two controls and replica identity with a new table, the old query should show nothing. Where a probe
creates its own objects, compare against a baseline taken after the setup and before the change, so the
new object itself does not count as the change. For the second, third, fifth and sixth probes, the new
object is the change.
1. † `grant create on schema public to anon;`
2. a `SECURITY DEFINER` function in a new schema, with `EXECUTE` and schema `USAGE` granted to `anon`;
3. a table without RLS in a new schema;
4. a `DO INSTEAD NOTHING` insert rule on a table the probe created;
5. an event trigger that calls a function the probe created;
6. a domain with a check;
7. a new table added to a publication the probe created, and then, separately, to † `supabase_realtime`;
8. `replica identity full` on a table the probe created;
9. † `alter default privileges for role postgres grant execute on functions to anon;`, with no schema.
   If the default ACL already equals this, use a privilege that really changes something, and say so;
10. controls: a table grant, and a disabled trigger, both on a table the probe created. Both queries
    must show them.

A probe that the new query misses is a finding. Report it; do not change the probe to fit. If a lock wait
or another builder's activity disturbs a probe, rerun it and say so. At the end, run the new query again
and show that the output still equals the first one. If it does not, say exactly which rows differ. Do
not try to repair them.

## Definition of done

- `pnpm run typecheck`, `pnpm test:unit` and `pnpm run audit:invariants:strict` pass.
- Two commits: the query, then the notes. Each ends with exactly one trailer naming the model that did
  the work; do not use a Claude co-author line.
- New notes file `docs/audits/reproducible-database-catalog-notes.md`, with the first heading
  `# Reproducible database: catalog coverage — notes`. Include what changed, every test touched by name
  (or "None"), each deviation, the real command output, a table of the probes with the old and new
  results, and **Blocked / Assumptions / Not verified**. Under *Not verified*, say that the new query was
  not run on the hosted project and that no hosted comparison was made. The old parity result covers only
  the old kinds. Say that integration and E2E tests were not run.
