# Shop window and shop admin redesign (design "D")

Goal: the shop window (#283) and the shop admin (#284) take the design from the owner's
"E-commerce UI Redesign" canvas. Platform pages (landing, sign-up, platform admin) keep their
old look. Owner decision 2026-12-14 (see `docs/decisions.md`); one PR for the whole redesign.

## How the design is scoped
- `<DesignScope/>` (`artifacts/store/src/components/design/DesignScope.tsx`) puts `theme-d` on
  `<body>` while the storefront layout or the admin layout is mounted. Platform layout never mounts it.
- `body.theme-d` in `index.css` redefines the neutral tokens (white surface, ink `#111318`,
  line `#E7E8EB`, control border `#D3D5DA`, field `#F5F6F8`, muted `#5E636E`, sale red `#D92D20`),
  radius 10 px for controls, no small shadows, and the motion tokens. On `<body>` so Radix portals
  (dialogs, popovers, toasts) get it too.
- The owner's accent (`--primary`, set by `ThemeApplier`) stays the one colour: it fills main
  actions, badges and progress and is never text (`--primary-text` handles the text case).
  The owner's secondary/background/text colours no longer paint shop surfaces under D; the canvas
  rule is "one colour per shop".
- Font stays Inter (decision 2026-12-13); the canvas uses Geologica only as a mock-up font.

## Motion
120 ms touch, 220 ms change, 400 ms appear, easing `cubic-bezier(.2,.8,.2,1)`. Helpers:
`.d-rise` (+ `--i` for a 40 ms stagger), `.d-fade`, `.d-pop`, `.d-press`, `.d-link`,
`.d-skeleton` with `useDelayedFlag` (skeleton only after 300 ms). All off under
`prefers-reduced-motion`.

## Work split (parallel, merged into one branch `feat/shop-redesign`)
1. Shop window A: header, announcement bar, footer, mobile bottom nav, home, product card.
2. Shop window B: listing, category, search, categories, product page, quick view, wishlist.
3. Shop window C: cart drawer, checkout, order tracking, account, login, empty/error states, info pages.
4. Admin A: shell (sidebar by role, top bar, Ctrl K quick search, phone bottom menu and plus menu), Today screen.
5. Admin B: selling screens (orders, counter, cash, money, returns, notifications, customers).
6. Admin C: stock and shop screens (stock, products, receipts, stocktakes, reservations, categories, settings, plan, pages).

## Rules
Visual and structural only: no business logic, API, route or permission change. Every visible
string through `t()` in az/ru/en. Existing tests keep passing; tests that pin old classes or
text are updated, never deleted or skipped.

## Blocked / Assumptions / Not verified
- Blocked: none.
- Assumptions: under D the owner's non-accent palette colours are ignored on shop surfaces.
- Not verified: integration and E2E tiers run only in CI; visual check on the test site after
  Ilkin's manual deploy.

## Open items after the redesign PR
- DRY left: side section navs (admin `stock-ui/SectionNav`, `profile/AccountNav`, `info/InfoLayout`) and search fields
  (`browse/SearchField`, `HeaderSearchBar`, admin `SearchInput`) are still separate.
- Admin screens restyled mostly by script, no per-screen layout pass: reservations, stocktakes, receipts, suppliers,
  margins, losses, gift boxes, categories, brands, coupons, banners, pages.
- Canvas items not built (no data/endpoint): variant picker, "bought together", second card image, card wishlist
  heart, WhatsApp buttons, delivery day/slot picker, gift module, Today hourly chart/feed/courier cash/profit, orders
  split pane/print/undo, till tile grid, settings modules/rules/domain/staff sections.
- Found, not fixed: gift boxes in staff menu but path blocked (`admin-layout/nav.ts`); sticky table header has no
  effect inside the scroll wrapper; `QuickViewModal` queries the database directly; admin takes only the accent.
- Not verified: no local browser, so no screenshots and no Playwright CT run; check on the test site.
