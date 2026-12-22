---
name: real-screenshot
description: "Takes real screenshots of a changed screen from the app running on localhost with Playwright, desktop and phone width, and puts them in the PR. Use for every PR that changes what a screen looks like or does, before asking the owner to review it, and never instead with a mock or a drawing."
---

# Real screenshots for a UI PR

The owner reviews a screen from pictures of the real app, not from a mock, a canvas or a description. A picture
must come from this branch running on localhost against a local or test database, with real rows on the screen.

## 1. Run the app

Local Supabase stack, the API on :5000 and the store on :3000, as CI does (`.github/workflows/test.yml`,
"integration-e2e": export env, `seed:test`, build and start the API). Windows traps (no `.env` loading, port
5000 taken): `docs/knowledgebase/local-dev-environment.md`. Never point it at the production project.

## 2. Sign in once, reuse the session

`artifacts/store/tests/e2e/auth.setup.ts` signs in the test admin and staff and saves `tests/e2e/.auth/*.json`
(git-ignored, live tokens; never commit or attach them). The admin locale is pinned to English there; set
`admin-locale` to `az` in `localStorage` for the owner's pictures, since the shops use Azerbaijani.

## 3. Shoot

A throwaway spec, `artifacts/store/tests/e2e/_shots-<pr>.spec.ts` (the config only looks in `tests/e2e/`, and its
`setup` project signs in first), run with `pnpm --filter @workspace/store exec playwright test _shots-<pr>`.
Delete it before you commit; `git status` must not list it. For each changed screen:

- desktop 1280×800 and phone 390×844 (the owner approves phone designs at 390 px);
- the empty state, the normal state with data, and the error or limit state the PR adds;
- wait for an element that only renders once the data has loaded (`networkidle` does not work with wouter);
- `await page.screenshot({ path, fullPage: true })`.

## 4. Put them in the PR

Commit the PNGs under `docs/screenshots/<pr-or-issue>/` only if the owner asked for them in git; otherwise attach
them to the PR description or a PR comment. Name each picture by screen, width and state. Under the pictures say
which database they came from and what you could not show.

## When you cannot run a browser

Some sessions cannot download Playwright's browser. Then say so in the PR, list the screens that need pictures,
and leave the step to a session that can (the owner's machine). Never send a mock in place of a screenshot.
