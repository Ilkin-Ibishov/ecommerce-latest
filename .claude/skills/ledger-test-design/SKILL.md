---
name: ledger-test-design
description: >-
  Use when designing tests for the stock ledger or inventory, before refactoring the order, cart
  or stock paths, or when writing a property, conformance, concurrency, exploration or
  preservation test. Gives the required inventory coverage, the test-file suffixes and the
  refactor discipline.
---

# Designing ledger and refactor tests

Tiers, commands and what may be claimed as passing: skill `testing-tiers`.

## Required coverage for inventory work
- A property or concurrency test asserting the ledger sum equals on-hand quantity after
  interleaved operations, including failures and rollbacks.
- A test that a quantity cannot be changed through any route without producing a movement row.
- A test per RLS policy added: a user of tenant A cannot read or write tenant B's rows.

## Test taxonomy — use the suffix that states intent

This repo already encodes intent in filenames. Follow it.

| Suffix | Answers | Written when |
|---|---|---|
| `.test.ts` | Does this unit do what it claims? | With the code |
| `.property.test.ts` | Does this invariant hold across generated inputs? | With the design |
| `.integration.test.ts` | Does it hold against real Postgres, HTTP and RLS? | With the migration |
| `.conformance.test.ts` | Do the model and the real system agree? | With the ledger |
| `.exploration.test.ts` | What does the code do *today*? | **Before** changing it |
| `.preservation.test.ts` | Did behaviour that must not change, change? | **Before** the refactor |

## Refactor discipline

A large refactor fails quietly, not loudly. Before changing the order, cart or stock paths:

1. Write `.exploration.test.ts` files capturing what they do now — including behaviour that looks
   wrong. You are recording, not judging.
2. Promote what must survive into `.preservation.test.ts`.
3. Only then refactor. A preservation failure is either a regression or an intended change, and the
   design note must say which **before** the test is touched.

**A preservation test may not be edited in the same commit as the code it guards.** If behaviour
genuinely should change, that is a separate commit with its own justification.

## Conformance testing the ledger

`tests/helpers/stock-model.ts` is a pure in-memory model. Today the property tests assert that the
*model* is correct, which proves nothing about the system — the read-modify-write bug in
`admin/orders.ts` was invisible to all of them.

Use the model as an **oracle** instead: apply the same generated sequence of operations (sales,
receipts, adjustments, cancellations, concurrent pairs) to both the model and the real database
through the real API, and assert they agree, and that the ledger sum equals the stored quantity.

## Concurrency tests must actually be concurrent

A sequential loop passes against a read-modify-write implementation. Use genuinely parallel
requests, or the test asserts nothing about the bug it exists to catch.
