# Slice NAV-1 — Admin navigation by module, and a calmer "Bu gün"

Status: active — G1: design note `docs/design-notes/nav-1-admin-modules.md` written 2026-12-18, waiting for the owner's yes. Owner approved the module map and the two board sets on 2026-12-16.
Repo: `ecommerce-latest`, front end only (`artifacts/store`). No migration, no API change.

## Why

A small shop owner opens the admin for the first time and sees 30 menu items in 6 groups, then a first page with
about ten blocks of numbers (7 KPI tiles, a chart, two tables, two breakdowns). Both make the product look harder
than it is. Two changes fix most of it:

1. **The menu becomes 8 modules plus Parametrlər.** A module's sub-pages become tabs inside the module page. Nothing is
   removed; every page stays one or two clicks away.
2. **"Bu gün" answers one question: "what do I need to do now?"** It keeps the waiting work and three numbers for
   today. Period numbers, charts and tables move to a new Pul › Hesabatlar page.

A second reason: the module list is the unit we will later switch on and off per store (slice MOD-1, the release
by modules: first the stock release). Build the module map so that a list of enabled modules can filter it later
without touching the screens again.

## Design source (canvas "E-commerce UI Redesign")

| Board | What it shows |
|---|---|
| 71 · Naviqasiya: 8 modul, tab-lar, pilot və satıcı | Owner, pilot and seller sidebars; the header + tabs of every module |
| Modul başlığı və tab-lar (component) | Module title, main action, tab row, urgent count on a tab |
| Admin menyu komponenti (`AdminSidebar`) | The sidebar itself; all desktop admin boards now use it |
| 10 · Admin: Bu gün | New Today (tweaks: `pilot`, `setup`) |
| M1 · Bu gün | New Today on the phone |
| M11 · Daha çox | Phone "More" sheet as a module list, each row naming its tabs |
| M27 · Modulun içi telefonda | Module page on the phone: chip tabs that scroll sideways |
| Mobil admin alt menyu (component) | Bottom bar; `pilot` tweak shows how it changes when modules are off |

Where the canvas and this spec differ on a route or a rule, this spec and `docs/business-rules.md` win.

## The module map

Every current `navItems` entry belongs to exactly one module. Routes do not change.

| Module (key · label) | Tabs in order → route | Notes |
|---|---|---|
| `today` · Bu gün | — → `/admin` | owner only (as today) |
| `till` · Kassa | Sat → `/admin/counter` · Satışlar → `/admin/counter/sales` | |
| `orders` · Sifarişlər | Sifarişlər → `/admin/orders` · Rezervlər → `/admin/reservations` · Qaytarmalar → `/admin/returns` · Kuryerdəki mallar → `/admin/courier-units` | |
| `products` · Məhsullar | Məhsullar → `/admin/products` · Kateqoriyalar → `/admin/categories` · Brendlər → `/admin/brands` · Hədiyyə qutuları → `/admin/gift-boxes` | |
| `stock` · Anbar | Qalıq → `/admin/inventory` · Mal qəbulu → `/admin/receipts` · Sayım → `/admin/stocktakes` · Nə sifariş etməli → `/admin/inventory/reorder` · Təchizatçılar → `/admin/suppliers` · İtkilər → `/admin/reports/losses` | İtkilər moves here from the money group |
| `money` · Pul | Xülasə → `/admin/money` · Kassadakı pul → `/admin/cash` · Kuryerdən pul → `/admin/cash/courier` · Borclar → `/admin/counter/debts` · Hesabatlar → `/admin/reports` (new) | Kassa tarixçəsi (`/admin/cash/history`) is reached from inside Kassadakı pul, owner only. Qazanc hesabatı (`/admin/margins`) is reached from Hesabatlar |
| `customers` · Müştərilər | Müştərilər → `/admin/users` · Kuponlar → `/admin/coupons` · Rəylər → `/admin/comments` | |
| `storefront` · Vitrin | Bannerlər → `/admin/banners` · Məlumat səhifələri → `/admin/pages` | Board 71 also shows a "Görünüş" tab. Moving the Branding and Typography tabs of Settings there is optional in this slice: propose it in the design note if it is cheap |
| `settings` · Parametrlər | Mağaza → `/admin/settings` · Paket → `/admin/plan` · Kim nə etdi → `/admin/audit` | Pinned at the bottom of the sidebar. Settings already has inner tabs; the page must never show two tab rows: either lift its inner tabs into the module tab row or keep them and drop "Mağaza" as a tab label. Choose in the design note |

**Bildirişlər** leaves the menu: the bell in the top bar already opens `/admin/notifications` and shows the unread
count. **Satışlar** (`/admin/counter/sales`) has a route but no menu entry today; it becomes a Kassa tab.

### Role rules (unchanged, only regrouped)

- A tab follows today's rules exactly: `adminOnly`, then `isStaffAllowedAdminPath` for everyone else.
- A module shows when at least one of its tabs is visible to the role. Its menu link opens its first visible tab.
- With today's rules a seller therefore sees Kassa (Sat, Satışlar), Sifarişlər (all four tabs), Məhsullar (Hədiyyə qutuları
  only), Anbar (Qalıq, Sayım) and Pul (Kassadakı pul, Kuryerdən pul, Borclar). No Bu gün: the dashboard stays owner-only.
  Board 71's seller sidebar matches this.
- Do not loosen or tighten any permission in this slice. Direct URLs keep working as they do now.

### Flag-ready shape (no flags yet)

Put the map in one place (today `admin-layout/nav.ts`). The sidebar, the phone bar, the "More" sheet, the command
palette and the module page header all read it. One function decides what a user sees, roughly
`visibleModules(role, enabledModules = ALL)`; MOD-1 will pass the store's enabled modules. No screen should hard-code
a module list.

## Screens

### Sidebar (desktop)

8 module links in the order above, then a flexible gap, then Parametrlər, "Vitrinə bax ↗", and the user row. No
group headings. Only urgent counts stay (red pill: waiting work on Bu gün, new orders on Sifarişlər); drop neutral
counts such as the product total. The active module is the one that owns the current route (longest-prefix match,
as `activeNavHref` does now); it gets `aria-current="page"`.

### Module page header

Title (the module label), the module's main action on the right where the board shows one (Kassa: + Yeni satış,
Sifarişlər: + Yeni sifariş, Məhsullar: + Məhsul, Anbar: + Mal qəbulu), then the tab row. The active tab has
`aria-current="page"` and the underline. A tab may carry an urgent count (Rezervlər expired, Nə sifariş etməli,
Rəylər waiting). One shared component renders this for every module page; pages stop rendering their own title.

### Phone

- Bottom bar: unchanged in behaviour (owner: Bu gün, Sifarişlər, +, Pul, Daha çox; seller: Kassa, Sifarişlər, +,
  Kassadakı pul, Daha çox), but its tabs come from the module map.
- "Daha çox" sheet: one row per module that is not on the bar, each with its tab names as a one-line subtitle
  (board M11), then Parametrlər.
- Module page: the tab row becomes chips that scroll sideways (board M27). The active chip is scrolled into view on
  load. Touch targets at least 44 px tall where the row allows, never under 40 px.

### Bu gün (board 10 and M1)

Keep, top to bottom:
1. `OnboardingChecklist`, only until it is complete (board 10 with `setup` on shows the compact form; adopt it if
   cheap, otherwise keep the current one).
2. Greeting and "N iş sizi gözləyir", with "+ Yeni satış" and one secondary button.
3. **Three tiles, always today, compared with yesterday**: Bu gün satış (AZN, ▲/▼ % vs yesterday), Satış (count;
   sub-line "N kassada · N onlayn"), Az qalan mal (count of low-stock signals, links to Anbar › Nə sifariş etməli).
   No period picker on this page.
4. **Sizi gözləyir**: the existing queue (`buildQueue`). The low-stock alert becomes one queue item instead of its
   own block.
5. A link "Bütün rəqəmlər və hesabatlar →" to Pul › Hesabatlar.

Remove from this page: `RecentOrdersTable`, the 7-tile `TodayNumbers`, `SalesByDay`, `TopProductsTable`, both
`BreakdownBars`. Do not delete the components: they move.

### Pul › Hesabatlar (new route `/admin/reports`, owner only)

Hosts what left Today: the period picker (default this month), the KPI tiles, sales by day, top products, orders by
status, revenue by category, plus a link to Qazanc hesabatı (`/admin/margins`). Same data hooks as today; no new
queries.

## Acceptance criteria

Each one gets a test (unit for the map, Playwright for the rest). Write the tests before changing the screens.

1. **Map is complete.** Given the module map, every route that was in `navItems` before this slice appears as a tab
   of exactly one module, except `/admin` (Bu gün) and `/admin/notifications` (top-bar bell). Unit test.
2. **Owner menu.** Given an owner on a 1280 px screen, the sidebar shows exactly Bu gün, Kassa, Sifarişlər,
   Məhsullar, Anbar, Pul, Müştərilər, Vitrin, and Parametrlər pinned below them.
3. **Active module and tab.** When the owner opens `/admin/receipts`, "Anbar" in the sidebar and "Mal qəbulu" in
   the tab row both have `aria-current="page"`. Same check for `/admin/counter/debts` (Pul › Borclar) and
   `/admin/gift-boxes/:id` (Məhsullar › Hədiyyə qutuları).
4. **Seller.** Given a seller, the sidebar shows Kassa, Sifarişlər, Məhsullar, Anbar and Pul only, with exactly the
   tabs listed under Role rules; Anbar shows no "Nə sifariş etməli", Pul shows no Xülasə or Hesabatlar; opening an
   owner-only URL behaves exactly as before.
5. **Notifications.** The sidebar has no Bildirişlər item; the bell shows the unread count and opens
   `/admin/notifications` on desktop and phone.
6. **Today.** The owner's `/admin` shows three number tiles for today with a comparison to yesterday, the waiting
   queue and the reports link, and no chart, no table, no status or category breakdown, no period picker.
7. **Reports.** `/admin/reports` shows the period picker and every block removed from Today, with the same numbers
   Today showed before for the same period. A seller gets the same answer as for any owner-only page.
8. **Phone.** At 390 px: the bottom bar works as before; "Daha çox" lists the remaining modules with their tab names;
   a module page shows scrolling chips with the active chip visible.
9. **Search.** The command palette (Ctrl K) still finds every page by its tab name.
10. **Nothing lost.** No route removed; deep links and browser back work; new labels exist in az, en and ru.

## Out of scope

Per-store module switches and the pilot mode (MOD-1). Any API, migration or permission change. Tomorrow's delivery
count on Today (needs data that Today does not load yet; add it only if `useDashboardData` already has it).
Redesign of the pages inside the modules beyond dropping their own title in favour of the shared header.

## Risks to watch

- Existing Playwright tests that click sidebar labels (`Admin.Nav.*`) will need new selectors: update them, never
  skip or delete them.
- Settings has its own tabs: avoid two tab rows on one page (see the map).
- `activeNavHref` uses longest prefix; `/admin/counter/debts` must resolve to Pul, not Kassa. Cover it in test 3.
