# Design D full rollout (latest canvas, all surfaces)

Goal: bring the whole product to the owner's latest "E-commerce UI Redesign" canvas (local copy
`Documents\Claude\ecommerce-design\01-E-commerce-UI-Redesign`, version 1797279552-8114): shop window, shop admin,
admin phone and courier, **and the platform pages**. Source of findings: the 2026-12-15 design audit
(5 reviewers, code read only, no browser check yet).

## Owner decisions taken for this note (2026-12-15, in chat)
1. Scope: everything, including platform (Landing, sign-up, Platform admin). This **replaces** the 2026-12-14 rule
   "platform pages keep their old look" (`docs/rules/09-design.md`, `shop-redesign.md`, `STATUS.md`).
2. Font: **Geologica** (`300;400;500;600;700`, replacing Inter). Match the design canvas faithfully across all screens.
3. Canvas items that need new data or endpoints are built in later phases, each with its own design note.
4. The audit's P0/P1 bugs are fixed together with the screen they sit on, not in a separate PR.
5. `AdminSuppliers` and `AdminCustomerErase` stay post-v1.

## Kept from earlier decisions
One accent per shop, never text colour. Radius 6/10/16, no card shadows. Amounts `12.50 AZN`, missing `—`.
Gift is a module, off by default. Visual and structural only unless a phase says so.

## Phases (one branch and PR per phase, 2-4 tasks per round, max 2-3 in parallel)

### R0 Foundation (first, everything depends on it)
- Tokens: make D shadows real (Tailwind v4 ignores `--shadow-*` overrides today); `rounded-xl` = 12 px under D
  (add `--radius-photo`); dark text tokens for danger and warning (AA); `--primary-text` computed against white and
  also set in admin; `pickOnColors` uses `#FFFFFF`; pin Geologica under D.
- Mount `DesignScope` on `/admin/setup`; `useLayoutEffect` in `DesignScope`.
- Loading: replace `PageFallback` bouncing loader with a delayed D skeleton; one `prefers-reduced-motion` rule for all
  animation (spinners, sheets, inputs, switch, tabs).
- Primitives: `Input` invalid state (2 px, stays red on hover) and `--ring`; `ToastClose/ToastAction` on success;
  `UnderlineTabs` skips disabled; `RollingNumber` roll-in once; 44 px touch (Dialog close, Checkbox, Switch);
  `Badge sm` 12 px; remove `₼`; i18n for `Spinner`/`Breadcrumb` labels.
- Fix #390 (staff menu), #391 (sticky header) at the root (`D_TABLE_WRAP`).
- Exit: `typecheck`, `test:unit`, `audit:invariants`; Playwright CT for the touched primitives.

### R1 Shop window (desktop and phone)
Home, listing, category, search, product, quick view, cart drawer, checkout, tracking, account, wishlist, info and CMS
pages, login, states, header, footer, bottom nav. From the audit: P0 items 3-9 (focus steal, titles, search stock/sale
data, reorder slug, `RecentlyViewed` and `SearchSuggestions` to D, pickup address), h1, double `d-rise`, star tiles,
bottom nav 4 tabs and active state, cart drawer z-index, success "Track order" link, checkout stepper/city search/
free-delivery bar, `LoginModal` focus trap, `CmsPage` in `InfoLayout`, filter count, sticky mobile filter bar.
Not here (needs data): variants, bought together, second image, card heart, WhatsApp, delivery slots.

### R2 Shop admin: selling and money
Shell (sidebar groups to the canvas, bell in sidebar, count badges), Today, notifications (filters, day groups),
orders (tabs, per-method steps), new order, counter (cash buttons, `AZN`, `RollingNumber`), debts, returns (steppers,
reason chips), money, cash close, bank, expenses, couriers, reviews, customers, coupons, margins, losses, audit.
Un-migrated dialogs: `ConfirmDialog`, `CreateDepositModal`, `AddStaffModal`, `UserRoleControl`.

### R3 Shop admin: stock, shop, settings
Inventory, reorder, products (+ `BulkBar` floating bar, `PriceCell`, `StockCell`), product form (double borders, image
panel, variants), import, categories (tree + side form), brands, receipts, stocktakes, reservations, gift boxes,
banners, pages and editor, delivery (own page), settings (drop 6 colours and font tab, one save bar), plan, own domain
(moved to Settings, Copy buttons, status), onboarding, suppliers (post-v1: hide or leave), dead `BundlesPage` removed.

### R4 Admin phone and courier
`+` button vs `StickyActionBar`, clipped tables (`Stocktakes`, `AgedReservations`), `LookupBox` focus on touch,
14 tables to `.admin-cards`, 44 px floor and 16 px inputs, sheets as `BottomSheet`, courier card (cash, prepaid,
map, partial refusal with the existing `refused_lines`, no `window.confirm`).

### R5 Platform
`DesignScope` on platform layout; Landing and sign-up from `Landing`, `MLanding`, `SignupCard`, `LandingNotes`
(copy fixes first: no "3 satış nöqtəsi", card and own-domain FAQ); Platform admin shell and stores master-detail
from `PlatformAdmin`; Satio brand mark from `04-Satio-brend-qaralamasi`; `/platform` strings to AZ.
Landing uses `build-landing.ts`, so it needs a build check, not only the dev server.
Sign-in screens for the platform and the store admin are on the canvas (boards 69, 70, M25, M26): `docs/archive/design-notes/login-screens.md`.

### R6+ Data-dependent canvas items (one design note and issue each, later)
Category filters API, variants, delivery slots and payment choice, courier pay rules, "where is my money" pockets,
orders split pane and print forms, camera scanner, staff approval and OTP sign-in, modules, staff invites,
invoice history, per-staff activity. SQL, money and auth parts are built on the `pro` tier.

## Rules for every phase
- Run `modern-web-guidance` search before UI code. All strings through `t()` in az/ru/en; the i18n consistency test
  must pass. Use `Field`/`Input`/`Notice`/`Money`/`Checkbox`/`Switch`/`SegmentedControl`/`BottomSheet`; no new raw
  inputs, no hardcoded Tailwind palette colours, no `font-mono` for numbers.
- Tests that pin old classes or text are updated, never deleted or skipped. No file over 200 lines unless noted.
- Visual check: with the browser and the seeded test data (see below) at 390, 768 and 1440 px, before each PR.

## Test data for the visual check
Test project already has 7 496 products, 1 121 orders, 5 661 till sales, 348 reservations, 868 stocktakes; 3 banners
and 3 delivery methods were added. Missing: comments, expenses, returns, counter customers and debts, cash movements,
courier handovers, bank data. Ledger tables cannot be deleted, so create them through the API or the UI (one script
`scripts/seed-design-review.ts`, test project only, never production).

## Suggested better approach (trade-off)
Do R0 before anything else and merge it alone: it changes every screen a little, and doing screens first would mean
re-doing them. Cost: about a day before any screen visibly changes.

## Blocked / Assumptions / Not verified
- Blocked: none.
- Assumptions: the local canvas folder is the latest; platform is in scope; `docs/decisions.md` gets the new row.
- Not verified: everything in the audit comes from reading code. The first visual check happens at the start of R0.
- Question for the owner: `AdminSuppliers` and `AdminCustomerErase` are marked "after v1" on the canvas. Keep them out?
