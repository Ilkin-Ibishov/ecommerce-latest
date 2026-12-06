# QA UI & i18n Fixes Notes (`claude/qa-storefront-ui`)

## Blocked / Assumptions / Not verified
- **Blocked:** None.
- **Assumptions:**
  - `GET /api/pages?locale=<locale>` returns `title: ""` when a translation exists with an empty string; `Footer.tsx` and `Header.tsx` fetch a fallback locale (`en` or `az`) only when at least one nav page has an empty title, and hide any page that remains empty.
  - `useDocumentHead` sets `canonical` to `${window.location.origin}${window.location.pathname}` when not explicitly provided.
- **Not verified:**
  - `pnpm test:integration` (`api-integration`) was not run locally (requires Supabase credentials and API server on `:5000`).
  - Full `pnpm test:unit` had 9 pre-existing 5000ms timeouts under parallel CPU load on baseline; targeted unit tests (`nav-pages.test.ts` and `i18n-preservation.test.ts`) were run after the final edit.

## Tests deleted, renamed, or weakened
None.

## Command output
### `pnpm run typecheck`
```
Scope: 5 of 12 workspace projects
artifacts/supabase-types typecheck: Done
scripts typecheck: Done
artifacts/mockup-sandbox typecheck: Done
artifacts/api-server typecheck: Done
artifacts/store typecheck: Done
```

### `npx vitest run --project store-unit src/__tests__/nav-pages.test.ts src/__tests__/i18n-preservation.test.ts`
```
 ✓ |store-unit| src/__tests__/nav-pages.test.ts (3 tests) 16ms
 ✓ |store-unit| src/__tests__/i18n-preservation.test.ts (36 tests) 41ms

 Test Files  2 passed (2)
      Tests  39 passed (39)
```

### `pnpm run audit:invariants`
```
All invariant checks passed.
```

### `pnpm run docs:index`
```
0 index file(s) written.
```

## i18n free-delivery consistency test (follow-up)
- `artifacts/store/src/__tests__/i18n-consistency.test.ts`: the "freeDelivery ... 100" test now covers `AnnouncementBar.message`, `TrustBadges.freeDeliverySubtitle`, `ProductDetail.freeDeliveryOver`. Each key must use the same form (`{amount}` placeholder or literal 100) in az/ru/en. Not deleted, skipped or weakened to fewer keys (it now checks more).
- `cnt-001-site-settings-upload.test.ts` (6/6) and `db-redact.test.ts` (4/4) pass in this branch; no baseline failure reproduced, nothing fixed.
- Ran: `pnpm exec vitest --run --project store-unit` on the three files: all pass (17, 6, 4 tests).
