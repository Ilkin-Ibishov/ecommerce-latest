# STK-022: Stocktake numbers are the last six digits of a millisecond timestamp and can collide with the unique constraint

Status: open
Severity: low
Type: defect
Area: Stocktakes (API)
Files: artifacts/api-server/src/routes/admin/stocktakes.ts:57, supabase/migrations/20261130061537_remote_schema.sql:737

## Problem
`stocktake_number` is `ST-` plus the last six digits of `Date.now()`, a value that wraps every 1,000,000 ms (about 16.7
minutes) and carries no order. The column is `UNIQUE`, so any two stocktakes whose creation times share those six digits
make the second insert fail with a raw duplicate-key error, and numbers are not chronological for the owner.

## Evidence
- `const stocktakeNumber = \`ST-${Date.now().toString().slice(-6)}\`;` (stocktakes.ts:57).
- `CONSTRAINT "stocktakes_stocktake_number_key" UNIQUE (stocktake_number)` (remote_schema.sql:737).
- Error surfaced as-is: `if (error) return res.status(400).json({ error: error.message });` (stocktakes.ts:70).
- Receipts use the full timestamp in base 36 instead (`GR-${Date.now().toString(36).toUpperCase()}`, receipts.ts:107).

## Impact
Rare but unexplained "duplicate key value violates unique constraint" failures when starting a count; document numbers that
do not sort by date.

## Fix
Generate the number from a database sequence (or the full timestamp like receipts) in a small migration with a column
default, and drop the client-side construction.

## Acceptance
- Creating stocktakes never fails on `stocktakes_stocktake_number_key`.
- Stocktake numbers increase with creation time.
