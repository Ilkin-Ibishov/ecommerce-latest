# NAV-1: admin menu by module, a calmer "Bu gün"

Status: G1 approved by the owner 2026-12-18 (§6, §7 accepted). Spec: `docs/tasks/nav-1-admin-modules.md` (the module
table, tiles and labels live there). Test plan: `docs/audits/nav-1-admin-modules-qa.md`. Front end only.

## Facts this design rests on

1. The bell was phone-only (`md:hidden`); removing Bildirişlər from the menu needs it on every width (AC5).
2. `get_dashboard_summary` reads `public.orders` only, so it misses till sales (`counter_sales`). The tiles use
   `GET /admin/money/summary?from&to` (owner only, Baku days, returns netted), as the Pul page does.
3. Every tab page renders `AdminPageHeader`. `GET /admin/inbox?limit=1` returns `needs_you` counts per key.
4. The canvas is view-only for Claude; the boards are read through the spec. Visual match: G4 demo.

## 1. Module map (`admin-layout/modules.ts`)

- One `MODULES` list, the spec's table in order. `visibleModules(role, enabled)` is the one place MOD-1 will pass a
  store's modules.
- **Tab visible** = owner, or `!adminOnly && isStaffAllowedAdminPath(href)`. A module shows when one tab shows; it
  links to its first visible tab. The `action` follows the same rule.
- **Active** = longest prefix over each tab's `href` and `also`; `/admin` matches only itself. `also`: Borclar owns
  `/admin/counter/customers`, Hesabatlar owns `/admin/margins`.
- `PALETTE_EXTRAS` (Bildirişlər; Kassa tarixçəsi and Qazanc hesabatı for the owner) leave the menu but stay in Ctrl K.
- Badges (red, only when > 0) come from one shared `GET /admin/inbox?limit=1` (`useNeedsYouCounts`), refreshed on
  `admin-inbox-changed`. No new endpoint.

## 2. Shell

Sidebar: the 8 modules, a gap, Parametrlər pinned. Bell on every width. Top bar trail: module › tab. Phone bar and
the "Daha çox" sheet (rows with tab names as subtitle, Parametrlər last) and Ctrl K are built from the map.

## 3. Module header (`ModuleHeader`, above `PlanBanner`)

- On a tab's own route: module `<h1>`, the action, the tab row. On a deeper route: the tab row only; the page keeps
  its own `<h1>` and back link, so a page never has two.
- Tab row: `UnderlineTabs` from `md` up; below `md` a sideways chip row (44 px), active chip scrolled into view.
- `AdminPageHeader` reads a context: on a tab's own route it renders no `<h1>` and portals its actions and subtitle
  into the header. One file changes instead of ~28 pages.
- The action hides on the tab it links to. Orders and Products drop their own "new" link; Orders' status row
  becomes chips, so no page shows two underline rows.

## 4. Settings and Vitrin

Settings keeps its inner side rail and drops its `/admin/plan` link (Paket is a tab). No "Görünüş" tab in Vitrin:
branding sits inside the one Settings form with one save bar; splitting it is a follow-up if the owner wants it.

## 5. Bu gün and Hesabatlar

- Bu gün: onboarding, header, error notice, three tiles (today and yesterday from `/admin/money/summary`; no % when
  yesterday is 0), the queue (`useDashboardData` fixed at this month), a link to `/admin/reports`.
- Pul › Hesabatlar (`ReportsPage`, owner only): the period picker and every block that left Bu gün, on the same hook,
  so the numbers match (AC7). Nothing is deleted.

## 6. Where this differs from the spec

1. AC1 as written cannot pass: Kassa tarixçəsi and Qazanc hesabatı become inner pages. A route counts as covered
   when exactly one module owns it, as a tab, through `also` or by prefix.
2. No red pill on Bu gün: its number is the length of Today's list, which the layout does not load. The bell shows
   the total.
3. Header actions via a portal (§3); no Görünüş tab (§4); the current onboarding form is kept.

## 7. Gaps

- G-NAV1-1 (open, #467): Hesabatlar leaves out till sales, while the Bu gün tiles count them. Later SQL change.
- G-NAV1-2 (ruled 2026-12-18, `docs/decisions.md`): an online sale counts on the day it is delivered.
