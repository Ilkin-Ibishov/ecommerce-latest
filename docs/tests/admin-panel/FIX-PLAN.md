# Admin panel fix plan

How the 123 findings in [README.md](README.md) are split into fix rounds, which files each round owns, and the rules every round follows. Written 2026-12-05 by the orchestrator.

## Progress

| Date | What happened |
|---|---|
| 2026-12-05 | Audit finished: 123 tasks, commit `f8330d8`. |
| 2026-12-05 | Fix wave 1 started as five Claude sub-agents, one per area below, in worktrees `agent-a069ead…` (SHL), `agent-a3b0f14…` (CAT), `agent-a6b8354…` (ORD), `agent-aab0b39…` (STK) and `agent-a99489a…` (CNT). All five stopped on the Claude usage limit while still reading code. **No code was changed and nothing was committed in any of them.** Their worktrees are empty and safe to remove. |
| 2026-12-05 | The owner is continuing with AGY. **All 123 tasks are still `Status: open`.** |

## Before starting

- These tasks overlap open draft PRs. Check each one before fixing it:
  - **#57** `fix/order-admin-notes` moves admin notes to an admin-only table. That covers the `orders.admin_notes` part of API-002, and ORD-012 depends on it.
  - **#59** regenerates the database types and moves category links to `product_categories`. Re-check CAT-009 and CAT-028 against it; overlap is not verified.
  - **#56** fixes the reserved-stock check.
- `main` now includes #51 (`8692842`), so `pnpm db:rebuild` rebuilds a local database from tracked SQL. Use it to test the migrations.
- Run one area per builder round (`scripts/agent/run-agent.cmd`, skill `agy-builder-run`). Each area's files are disjoint from the others, so rounds can run in parallel on separate branches.

## Rounds and file ownership

**Wave 1 order:** critical first, then high, then medium, then low.

**Left out of wave 1:**
- The i18n tasks: CAT-021, ORD-019, STK-019, CNT-017 and SHL-015. They all edit the same locale JSON files, so run them as one round (skill `locale-key-add`).
- SHL-002 (`adminJson` returns `any`). Run it after the area rounds, because typing the function breaks every call site.
- API-014 (OpenAPI drift). Run it last.

### SHL — shell and shared infrastructure
**Tasks:** SHL-001, SHL-003 to SHL-014, SHL-016, SHL-017, API-009 and API-012.
- SHL-001 here covers only the shared side: `useAdminList`, `Pagination`, `DataTable` and `SearchInput`. Each area round adopts them on its own pages.
- SHL-004 here covers only the shared toast and error convention.

**Owns:**
- `artifacts/store/src/lib/admin-fetch.ts` (but not the signature of `adminJson`)
- the admin hooks in `artifacts/store/src/hooks/`
- `components/admin/{DataTable,Pagination,SearchInput,SortableHeader,TableEmptyState,ConfirmDialog,CSVExportButton,user-error-key}`
- `components/admin/dashboard/**`
- `pages/admin/{AdminLayout,DashboardPage}.tsx`
- the admin part of `App.tsx`
- `api-server/src/routes/{auth,store-metrics}.ts` and `routes/admin/index.ts`

**Rule:** keep the shared hooks and components backward compatible. Add options; don't rename anything.

### CAT — catalog
**Tasks:** every CAT task except CAT-021, plus API-007. API-001, API-006, API-010 and API-013 apply to this round's routers only.

**Owns:**
- `pages/admin/{ProductsPage,ProductFormPage,CategoriesPage,BrandsPage,BundlesPage,InventoryPage}.tsx`
- `components/admin/{ProductVariantManager,ProductImagePanel,Image*Tab,ImageGrid,ImageCandidateGrid,BulkBar,BulkPriceModal,CategoryFilter,PriceCell,StockCell,BarcodeVariantPicker,VariantMovementHistoryModal}`
- `routes/admin/{products,categories,brands-management,bundles}.ts`
- `routes/{products,product-images,inventory,categories}.ts`

### ORD — orders and sales
**Tasks:** every ORD task except ORD-019, plus API-004, API-005, API-008 and the orders/reservations part of API-002. API-001, API-006, API-010 and API-013 apply to this round's routers only.

**Owns:**
- `pages/admin/{OrdersPage,OrderDetailPage,CounterPage,CounterReceiptPage,CounterSalesPage,ReservationsPage,CouponsPage}.tsx`
- `components/admin/counter/**`
- `components/admin/{AgedReservationsList,CreateDepositModal}.tsx`
- `routes/admin/{orders,counter-sales,counter-lookup,reservations,coupons,whatsapp}.ts`
- `routes/{orders,coupons}.ts`

**Rules:**
- Order cancel, restock and status transitions must be atomic and idempotent. One Postgres function is enough.
- ORD-001: fix the deposit modal through `counter-lookup`, not through `stocktakes.ts`.

### STK — purchasing and stock
**Tasks:** every STK task except STK-019, plus API-003 and the stocktake/receipt part of API-002. API-001, API-006, API-010 and API-013 apply to this round's routers only.

**Owns:**
- `pages/admin/{ReceiptsPage,ReceiptDetailPage,SuppliersPage,StocktakesPage,StocktakeCountPage,StocktakeVariancePage,ReorderPage,MarginReportPage}.tsx`
- `components/admin/{NewReceiptModal,ReceiptLinesTable,ReceiptCostSummary,ReceiptScannerBar,SupplierModal,NewStocktakeModal,StocktakeRecentLines,StocktakeResolutionCard,StocktakeTypoModal,MarginKpis,MarginContributorsTable}.tsx`
- `routes/admin/{receipts,receipt-lines,suppliers,stocktakes,stocktake-lines,inventory-signals,margins}.ts`

**Rules:**
- Posted documents are immutable, and the movement ledger is the source of truth. Read skill `inventory-domain` first.
- `adminJson` still returns `any`, so give each call site a local response type that matches what the API actually returns.

### CNT — content, settings and users
**Tasks:** every CNT task except CNT-017, plus API-011. The `useAdminList` refetch part of CNT-005 belongs to SHL-003. API-001, API-006, API-010 and API-013 apply to this round's routers only.

**Owns:**
- `pages/admin/{BannersPage,PagesPage,PageEditorPage,CommentsPage,SettingsPage,UsersPage,AdminSetupPage,AuditPage,NotificationCenterPage}.tsx`
- `pages/admin/settings/**`
- `components/admin/{page-editor/**,notifications/**,AddStaffModal,UserRoleControl,LocaleSwitcher}.tsx`
- `routes/admin/{banners,comments,settings,users,inbox,usage}.ts`
- `routes/{pages,site-settings,bootstrap,banners,comments}.ts`

**Rule:** for CNT-002, never hardcode or commit the bootstrap secret, and never touch `.env`.

## Rules for every round

- **Before fixing:**
  - Re-verify each task against the code. If a task is wrong, say so in the notes and leave it open.
  - Fix the root cause with the smallest correct diff.
- **Code:**
  - No new dependencies.
  - No `as any`, no `@ts-ignore`, no lint disables.
  - Never delete a test or mark it `.skip`.
  - Never invent a name: read it in the migration or code that defines it.
- **Migrations:**
  - New timestamped files in `supabase/migrations/`, one concern per file. New tables get RLS.
  - Never run them against a remote project.
  - Make atomic stock or money writes a Postgres function.
- **Pagination:**
  - Server-side `range()` with `count: 'exact'` and a deterministic order.
  - On the page, use `useAdminList` and `Pagination` the way `OrdersPage.tsx` does.
  - Page size 25.
- **Writes:**
  - Check Supabase's `error` and return a real 4xx or 5xx.
  - The UI shows the failure. It never shows success when the write failed.
- **Frontend:** run the `modern-web-guidance` search before writing UI code, and prefer the platform feature (`<dialog>`, native validation).
- **Tests:** add offline Vitest tests for money, stock, status rules, pagination parameters and validation.
- **Closing a task:**
  - Fixed: set `Status: fixed` and add `## Resolution` (what changed, the commit, the test name).
  - Not fixed: leave it open and add `## Not fixed` with the reason.
- **Notes file:** `docs/tests/admin-panel/notes/<PREFIX>-fix-notes.md`, containing:
  - tasks fixed, and tasks left open with the reason
  - Blocked / Assumptions / Not verified
  - tests added and changed by name ("None" for deleted or weakened)
  - migrations added
  - the real output of `pnpm run typecheck`, `pnpm test:unit` and `pnpm run audit:invariants`
- **Commits:** small, as `fix(<scope>): <what> (<IDs>)`. Never on `main`.
