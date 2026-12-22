---
name: testing-tiers
description: Which test tier runs where (unit and env-validation offline; api-integration needs Supabase and a server; E2E needs Playwright), what may be claimed locally, and the no-delete, no-skip rule. Use when writing, running or reporting tests.
---

# Testing rules

## What a test must do
- Fail for one reason. If a test can fail for three unrelated causes, split it.
- Assert behaviour, not implementation. A test that breaks on a rename but not on a wrong result
  is worse than no test.
- Use the existing helpers in `artifacts/api-server/tests/helpers/` (and `tests/unit/helpers/`) rather than writing
  a parallel model of the same behaviour. `tests/unit/helpers/stock-model.ts` already simulates decrement
  semantics — extend it. A new integration file runs in its own store: `createTestStore` (`helpers/test-store.ts`
  says why).

## What is not allowed
- Deleting or skipping an existing test to make a suite pass. If it breaks, either the code is
  wrong or the test encoded an assumption that changed — say which, in the design note.
- Loosening an assertion to make it pass. Narrow it or fix the cause.
- Tests that pass because the thing under test was mocked away. If every dependency is a stub,
  the test asserts that stubs work.

## Test tiers and commands

Never claim `pnpm test` passed unless you ran it with a live database and running API server. In a fresh clone without Supabase credentials, run the unit tier.

| Command | Tier | Projects included | Environment requirements |
|---|---|---|---|
| `pnpm run test:unit` | Unit | `store-unit`, `env-validation` | None. Runs offline without credentials or servers. |
| `pnpm run test:integration` | Integration | `api-integration` | Supabase credentials (`.env` or `.env.test`) and API server running on port 5000. Mocked route tests also run locally with dummy env values: `pnpm exec vitest --run --project api-integration <file>`. |
| `pnpm test` | All | All projects above | Full environment: running API server + Supabase database. |

If `SUPABASE_URL` or required credentials are missing, `api-integration` tests fail loudly at setup. Do not fake credentials or skip tests to make `pnpm test` pass.

## Before declaring done
Run the checks in AGENTS.md › Commands. Report the actual output, not a summary of what you expect it to be. Say
plainly which tiers you could not run and why.

Designing tests for the stock ledger, a refactor of the order, cart or stock paths, or a concurrency or conformance
test: skill `ledger-test-design`.

## Integration tests must fail, not skip

A test that silently skips because a database URL is missing is a test that does not exist, and the
ones that skip are the RLS tests protecting tenant isolation. If a required database is absent, fail
loudly.

## Integration tests are written without a database — read the schema instead

You cannot run the integration tier, so nothing tells you a setup call is wrong until CI does.
Every round of M4 that added integration tests shipped setup errors. Before each one:

- For every `insert` in setup, open the table's `CREATE TABLE` (and any later `ALTER`) and supply
  every `NOT NULL` column without a default, and a value each `CHECK` and `UNIQUE` accepts.
- For every enum or status literal in a filter or an insert, find the literal in the migration that
  defines it. A value that does not exist is a `22P02` at run time, not a type error.
- Assert `error` is null on **every** setup call, so a broken fixture fails where it breaks.
- When a test looks a row up in a function's result, check the function's own `WHERE` clause first:
  a row the function rightly filters out is a test-data error, not a defect.

## A validation schema must match the thing it validates

A Zod schema for a database function's result takes its keys from that function's `RETURNS TABLE`,
same names, nothing invented, and `numeric` columns are never `.int()`. Prove it offline with a
test that reads the migration and the route as text and compares the two key lists (see
`invariant-*.test.ts`). M4 shipped schemas with five field names no function returned; every route
answered 500 and only CI saw it.
