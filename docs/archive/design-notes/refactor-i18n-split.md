# Design note: split i18n message files

Status: approved by owner delegation (msg cmsg_01HMUSawSRP7rujJCMc5Q5tm5YGQnrEQfrWhH3osnCusoK). Behavior-preserving.

## Change
`lib/i18n/messages/{az,en,ru}.ts` (~1900 lines each) become folders `az/`, `en/`, `ru/`. Each has
`index.ts` (composes the dictionary) plus fragments: `core`, `catalog`, `account`, `platform`
(storefront namespaces) and `admin/{inventory,catalog,content,layout,counter,sales,settings,procurement}`
(sub-namespaces of `Admin`). Imports of `.../messages/az` still resolve (folder index).
en/ru fragments use `satisfies Partial<MessageSchema>`; `index.ts` keeps `const x: MessageSchema`, so a missing key is still a typecheck error.

`scripts/audit/check-invariants.mjs` (`i18n-keys-exist-in-dictionaries`) now parses `az.ts` or the `az/` fragments
(`az/admin/*` gets the `Admin` prefix).

## Verification
Deep-equality test of old vs new az/en/ru objects passed (run once, not committed). Dictionary text is moved, not edited.

## Blocked / Assumptions / Not verified
- Blocked: none.
- Assumptions: open admin PRs (#110 is API-spec only) do not edit message files; a later PR touching them will need a rebase onto the new paths.
- Not verified: `pnpm test:integration` (CI).

Tests deleted, renamed or weakened: None.
