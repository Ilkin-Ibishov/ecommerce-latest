# Admin panel findings — open

These are the open findings from the 2026-12-05 audit of the shop admin panel. When a fix lands, set `Status: fixed`, add `## Resolution`, `git mv` the file to `docs/archive/admin-panel/` and delete its row here, all in the same commit. `pnpm run docs:index` fails if a task here is not open or the table does not match the files.

**6 open** (2026-12-07; `API-014` is partly done in Round F, see its Progress section). 117 fixed: 66 in waves 1–2C (#62, #64, #65, #66), API-002 (2026-12-06), 11 in Round B (`API-001`, `CAT-009`, `CAT-010`, `CAT-019`, `CAT-020`, `CAT-028`, `CNT-010`, `ORD-013`, `ORD-014`, `SHL-001`, `STK-011`), 11 in Round A (`API-006`, `API-010`, `API-011`, `CAT-012`, `CAT-024`, `CAT-026`, `CNT-008`, `CNT-009`, `CNT-020`, `SHL-004`, `STK-015`), 10 in Round D (`SHL-013`, `SHL-014`, `CAT-022`, `ORD-020`, `STK-020`, `STK-021`, `CNT-018`, `CAT-018`, `CAT-029`, `CNT-019`), and 18 in Round C (`API-007`, `API-009`, `STK-012`, `ORD-016`, `ORD-017`, `STK-022`, `CAT-025`, `CAT-027`, `CAT-014`, `CAT-023`, `SHL-017`, `SHL-010`, `SHL-016`, `CNT-012`, `CNT-014`, `CNT-021`, `STK-017`, `STK-018`). They are archived with the fix notes and the round rules (`docs/archive/admin-panel/FIX-PLAN.md`). A task with `## Progress` is partly done, so read that section first.

Prefixes: `CAT` catalog · `ORD` orders and sales · `STK` purchasing and stock · `CNT` content, settings, users · `SHL` shell and shared components · `API` admin API cross-cutting. File template: [TEMPLATE.md](TEMPLATE.md).

Group these in one round: i18n, which touches the same locale files (`CAT-021`, `ORD-019`, `STK-019`, `CNT-017`, `SHL-015`) · `API-014` (OpenAPI drift) goes last.

| ID | Severity | Type | Title |
|---|---|---|---|
| [CAT-021](CAT-021-hardcoded-strings-and-az-only-titles.md) | medium | i18n | Catalog components hard-code English or Azerbaijani UI strings and always show `az` titles |
| [CNT-017](CNT-017-hardcoded-english-strings-in-settings-and-content.md) | medium | i18n | Settings, page editor and shared admin controls show hardcoded English (and AZ-only titles) |
| [ORD-019](ORD-019-hardcoded-strings-in-reservations-and-counter.md) | medium | i18n | Reservations and parts of the counter bypass t(): English and Azerbaijani strings are hardcoded |
| [STK-019](STK-019-hardcoded-english-strings-in-stocktake-and-receipt-ui.md) | medium | i18n | Stocktake counting, variance review and several receipt/supplier/margin strings are hardcoded English |
| [API-014](API-014-openapi-spec-drift.md) | low | design | OpenAPI spec covers half the admin API and disagrees with what it does cover |
| [SHL-015](SHL-015-admin-hardcoded-strings-and-locale.md) | low | i18n | Shell, dashboard and shared admin components show hardcoded English, raw enum names and browser-locale dates |
