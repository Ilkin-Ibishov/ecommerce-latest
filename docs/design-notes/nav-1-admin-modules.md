# NAV-1 design note: admin menu by module, a calmer "Bu gün"

Status: G1, waiting for the owner's yes. Spec: `docs/tasks/nav-1-admin-modules.md` (owner-approved 2026-12-16).
Test plan: `docs/audits/nav-1-admin-modules-qa.md`. Front end only: no migration, no API change.

## What the code says (facts this design rests on)

1. `admin-layout/nav.ts` holds one flat `navItems` list (30 items, `adminOnly` flag, 6 groups). The menu filters on
   `adminOnly` only; the page gate in `AdminLayout.tsx` uses `isStaffAllowedAdminPath`. Every item that is not
   `adminOnly` also passes `isStaffAllowedAdminPath`, so applying both (the spec's rule) changes nothing today.
2. **The bell is phone-only.** `AdminTopBar` renders `NotificationBell` with `md:hidden`. On desktop the sidebar item
   is the only way to Bildirişlər, so removing it needs the bell on every width (AC5).
3. **Today's numbers ignore the till.** `get_dashboard_summary` reads `public.orders` only; till sales live in
   `counter_sales`. The tile "N kassada · N onlayn" cannot come from it. `GET /admin/money/summary?from&to` (S8, owner
   only, already used by the Pul page) returns `revenue`, `till.sales`, `online.orders` for Baku days, returns netted.
4. The queue (`buildQueue`) already has a low-stock row. `LowStockAlert` is a second copy of it.
5. Settings' inner sections are a vertical `SectionNav` (desktop) and a list (phone), not a tab row. It also links
   to `/admin/plan`.
6. `OrdersPage` has its own status row (`UnderlineTabs`), so Sifarişlər would show two underline rows.
7. 40 pages use `AdminPageHeader`; every future tab page uses it (Inventory through `InventoryHeader`).
8. `CashBoxPage` already links to Kassa tarixçəsi for the owner. `CounterDebtsPage` links to
   `/admin/counter/customers/:id`.
9. `GET /admin/inbox?limit=1` returns `needs_you` counts per key (`orders_pending`, `holds_overdue`,
   `reviews_pending`, `low_stock`, `counter_needs_owner`); `/admin/inbox/count` returns only the total.
10. The canvas (claude.ai) is view-only for Claude; boards are read through the spec. Visual match: G4 demo.

## 1. The module map (`nav.ts`, replaces `navItems`)

```ts
interface NavTab { href: string; labelKey: string; adminOnly?: true; also?: string[]; badge?: NeedsYouKey }
interface NavModule { key: ModuleKey; labelKey: string; icon: LucideIcon; tabs: NavTab[];
                      action?: { labelKey: string; href: string }; badge?: NeedsYouKey; pinned?: true }
export const MODULES: NavModule[];            // the spec's table, in order
export const ALL_MODULES: ModuleKey[];
export function visibleModules(role, enabled = ALL_MODULES): NavModule[];   // tabs filtered, empty modules dropped
export function activeRoute(location, modules): { module: NavModule; tab: NavTab } | null;
```

- **Tab visible** = owner, or `!adminOnly && isStaffAllowedAdminPath(href)`. A module shows when one tab shows; its
  link is its first visible tab. The `action` uses the same rule on its `href`.
- **Active** = longest prefix over every tab's `href` and `also` (the rule `activeNavHref` uses now). `/admin`
  matches only itself. Checked cases: `/admin/counter/debts` → Pul › Borclar (longer than `/admin/counter`);
  `/admin/reports/losses` → Anbar › İtkilər (longer than `/admin/reports`); `/admin/cash/history` → Pul ›
  Kassadakı pul (prefix); `/admin/gift-boxes/:id` → Məhsullar › Hədiyyə qutuları.
- `also`: Borclar owns `/admin/counter/customers`; Hesabatlar owns `/admin/margins`. Nothing else needs one.
- `PALETTE_EXTRAS`: Bildirişlər, Kassa tarixçəsi (owner), Qazanc hesabatı (owner). They leave the menu but stay
  findable in Ctrl K (AC9, AC10).
- Badges (red pill, only when > 0): module Sifarişlər ← `orders_pending`; tabs Rezervlər ← `holds_overdue`,
  Rəylər ← `reviews_pending`, Nə sifariş etməli ← `low_stock`. Counts come from one `GET /admin/inbox?limit=1`
  in `useAdminSession`, fetched with the bell count and on the same `admin-inbox-changed` event. One request
  per session, no new endpoint.
- Main actions: Kassa + Yeni satış (`/admin/counter`), Sifarişlər + Yeni sifariş (`/admin/orders/new`),
  Məhsullar + Məhsul (`/admin/products/new`), Anbar + Mal qəbulu (`/admin/receipts`).
- `visibleModules(role, enabled)` is the one place MOD-1 will pass a store's modules. No screen lists modules.
- `NAV_GROUPS`, `groupNavItems`, `navItems` and `activeNavHref` go. Their tests are rewritten against the new
  functions with the same intent (role filter, longest prefix, each item once), never deleted.

## 2. Shell

- **Sidebar** (`SidebarNav`, `AdminSidebar`): the 8 modules, then a flexible gap, then Parametrlər (pinned),
  "Vitrinə bax ↗", language, user row. No group headings, no neutral counts. Active module: `aria-current="page"`.
- **Bell**: shown in the top bar on every width (drop `md:hidden`), with the unread count.
- **Top bar trail**: module › tab instead of group › item.
- **Phone bar** (`mobileTabs`): built from the map. Owner: today, orders, +, money. Seller: till, orders, +, money
  (label `Admin.Shell.tabCash`, link = first visible tab = `/admin/cash`). Behaviour unchanged.
- **"Daha çox" sheet**: one row per module not on the bar, its visible tab names as a one-line subtitle
  (" · "-joined), Parametrlər last.
- **Ctrl K**: every visible tab (label = tab, hint = module) plus the visible `PALETTE_EXTRAS` and quick actions.

## 3. Module header (new `ModuleHeader`, rendered by `AdminLayout` above `PlanBanner` and the page)

- Shown when `activeRoute` finds a module with tabs (not Bu gün, not Bildirişlər).
- **On a tab's own route**: `<h1>` module label, the action slot on the right, then the tab row.
- **Deeper routes** (a detail page, cash history, margins): the tab row only, owning tab active. The page keeps
  its own `<h1>` and back link, so a page never has two `<h1>`.
- **Tab row** (`ModuleTabs`): from `md` up, `UnderlineTabs` (links, `aria-current`, keeps the active tab in view).
  Below `md`, a chip row that scrolls sideways, chips `min-h-11` (44 px), active chip scrolled into view on load.
  Both are in the DOM; the hidden one is `display:none`, so assistive tech and Playwright see one row.
- **Pages stop rendering their own title without being edited**: `AdminPageHeader` reads a small context from
  `ModuleHeader`. On a tab's own route it renders no `<h1>`, portals its `actions` into the header's action slot
  and shows its `subtitle` as the calm line under the tabs. One file changes instead of ~28 pages.
- The module `action` shows on every tab except the tab it links to. `OrdersPage` and `ProductsPage` drop their
  own "+ Yeni sifariş" / "+ Məhsul" link (the header has it); other page actions stay (Import, export, cash
  history link, the receipt modal button).
- Orders' status row becomes the same chip row (`ChipLinks`), so no page shows two underline rows.

## 4. Settings and Vitrin

- Keep the "Mağaza" tab and the inner `SectionNav`: it is a side rail, not a second tab row. Remove its
  `/admin/plan` link (Paket is now a tab).
- "Görünüş" in Vitrin: **not in this slice.** Branding and Typography are sections of the one Settings form with
  one save bar; moving them means splitting that form. Proposed as a follow-up if the owner wants it.

## 5. Bu gün (`DashboardPage`)

Top to bottom: `OnboardingChecklist` (current one; the compact `setup` form is not adopted), `TodayHeader`, the
error notice, `TodayTiles` (new), `TodayQueue`, the link "Bütün rəqəmlər və hesabatlar →" to `/admin/reports`.

- Queue: `useDashboardData` with the range fixed at this month, so `buildQueue` sees what it sees today. No picker.
- Tiles: `/admin/money/summary` for today and for yesterday (`bakuToday`, existing helpers in `money-api.ts`).
  - **Bu gün satış**: `revenue`, ▲/▼ % against yesterday's `revenue`, sub-line "Dünən: X AZN" so a morning dip
    (part of today against all of yesterday) reads right. No % when yesterday is 0.
  - **Satış**: `till.sales + online.orders`, sub-line "N kassada · N onlayn".
  - **Az qalan mal**: `signals.low_stock_count` (already loaded), links to `/admin/inventory/reorder`.
- `LowStockAlert` leaves the page (the queue row stays). The removed blocks move to Hesabatlar, none is deleted.

## 6. Pul › Hesabatlar (`ReportsPage`, route `/admin/reports`)

Owner only twice over: the tab is `adminOnly`, and the path is not in `isStaffAllowedAdminPath`, so a seller gets
the panel every owner page shows. Holds the period picker (default this month), `TodayNumbers`, `SalesByDay`,
`TopProductsTable`, both `BreakdownBars`, `RecentOrdersTable` and a link to `/admin/margins`. Same
`useDashboardData` hook, so the numbers equal what Today showed for the period (AC7). Components stay in
`pages/admin/dashboard/`; only their import moves.

## 7. Labels

New az/en/ru keys (skill `locale-key-add`): Vitrin; Sat, Qalıq, Xülasə, Hesabatlar, Mağaza; tiles; reports link.
Everything else reuses `Admin.Nav.*` and `Admin.Counter.salesLink`.

## 8. Where this differs from the spec

1. **AC1 as written cannot pass**: Kassa tarixçəsi and Qazanc hesabatı were in `navItems` but the spec's own map
   makes them inner pages. The test counts a route as covered when exactly one module owns it, as a tab or
   through `also` / prefix.
2. **No red pill on Bu gün.** Its number is the length of Today's list, which the layout does not load; any cheap
   count would disagree with the page. The bell already shows the total. Sifarişlər keeps its pill.
3. Main actions sit in the header through a portal (§3); Orders and Products lose their duplicate link.
4. "Görünüş" and the compact onboarding form are left out (§4, §5).

## 9. Gaps

- **G-NAV1-1**: Hesabatlar (the old dashboard numbers) counts online and phone orders only, not till sales, while
  Bu gün's tiles count both. Pre-existing; BA to rule whether `get_dashboard_summary` should add the till (a later
  SQL change, out of this slice). Blocks this slice: no. Issue #467.
- **G-NAV1-2** (owner): on Bu gün an online sale counts on the day it is **delivered** (as on the Pul page), not
  the day it was ordered. Blocks: tile 1 and 2 only.

## 10. Build plan

AGY `flash` (no SQL, money writes or auth), tests first. R1: map, sidebar, bell, top bar, phone bar, sheet,
Ctrl K, E2E selectors. R2: module header, tabs, `AdminPageHeader` context, badges. R3: Bu gün, Hesabatlar, labels.
New files stay under 200 lines (the map moves to `modules.ts` if `nav.ts` would pass it).
