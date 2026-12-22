---
name: flake-triage
description: "Decides whether a red test or CI run is a real bug, a test bug or a flake, then records it in an issue. Use when a CI job, E2E spec or local test fails for a reason the assertion does not make obvious, when someone calls a test flaky, or before re-running a failed job."
---

# Triaging a failing test

A re-run that passes proves nothing about the first failure. Find the cause, then decide.

## 1. Get the failure, not the log

Give the run id to subagent `ci-triage`: it returns the assertion, `file:line` and the tree, and keeps the
~40 KB log out of your context. By hand:

```bash
gh run view <run-id> --json jobs --jq '.jobs[] | "\(.name) \(.conclusion)"'
gh run view <run-id> --log-failed | tail -60
gh run download <run-id> -n playwright-report
```

The Playwright report holds `error-context.md` per failure: the full accessibility tree at the moment the test
failed. It once showed a page rendering perfectly in English while the assertion expected Azerbaijani,
something no reading of the diff would have shown.

## 2. Sort it

| What you see | It is | Next |
|---|---|---|
| The element is in the tree under another name | locale or label bug | skill `locale-key-add` |
| The element is absent | route, guard or fixture bug | read what the tree does show |
| Present and correct, or the file passes alone | timing or shared state | step 3 |
| `api-integration` red on rows another file made (a count, a cap, "any user") | shared store | give the file its own store (`createTestStore`) |

**A repeated test name does not mean a repeated cause.** Two unrelated bugs here produced one failing name.

## 3. Prove a flake before calling it one

Run the file alone, then beside the full tier, then twice on the same database
(`pnpm exec vitest --run --project <project> <file>`). Green alone and red beside others means shared state
(a global count, the first store, one admin phone): fix the test. A failure you can reproduce is a bug.

## 4. Record it

- Search first: `gh api -X GET search/issues -f q='repo:Ilkin-Ibishov/ecommerce-latest is:issue is:open <test name>'`.
- Add the run id to the open issue, or open one: title `test: <what fails> (<cause in a few words>)`; body with
  the run id, `file:line`, the cause and how you proved it; milestone `v1.1`.
- Never delete, `.skip()` or weaken the test, and never add a CI retry to hide it. A retry is the owner's call
  (the component tests' `retries: 1` in `playwright-ct.config.ts` was one).

## Known flaky, each with its issue

- `counter-sale.spec.ts` "completes counter sale with wedge scanner at desktop width" times out now and then.
- Two files sign in the same standing admin phone at once (#575).
- `goods-receipts-post-route.integration.test.ts` answers 409 beside other stock tests locally (#317).

Add a line only after step 3, with its issue number.
