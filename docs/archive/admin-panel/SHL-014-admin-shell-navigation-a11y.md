# SHL-014: Admin shell: hidden mobile menu stays in the tab order; nav has no current-page or landmark labels

Status: fixed
Severity: medium
Type: a11y
Area: `pages/admin/AdminLayout.tsx` (shell, sidebar, mobile top bar)
Files: artifacts/store/src/pages/admin/AdminLayout.tsx:224-310, artifacts/store/src/pages/admin/AdminLayout.tsx:237-243, artifacts/store/src/pages/admin/AdminLayout.tsx:245-269, artifacts/store/src/pages/admin/AdminLayout.tsx:315-337

## Problem
The sidebar element is rendered twice (desktop and mobile copies). On mobile the closed copy is
only translated off-screen, so all 18 nav links, the locale switcher and Sign Out remain focusable
and announced while invisible. The open drawer does not trap focus, does not close on Escape, and
does not return focus to the menu button. Active links have no `aria-current`; the `<nav>` has no name.

## Evidence
- `AdminLayout.tsx:304-310` — `{Sidebar}` rendered in a `hidden md:flex` wrapper and again in a
  `md:hidden` wrapper.
- `:225-230` — closed state is `-translate-x-full`; no `inert`, `aria-hidden`, or `hidden`.
- `:237-243`, `:316-321` — open/close buttons; no `aria-expanded`/`aria-controls`, no Escape
  handler anywhere in the file, no focus move.
- `:245` — `<nav className=…>` without `aria-label`; `:250-256` — active state is only a CSS class,
  no `aria-current="page"`.
- `:240`, `:319` — `aria-label="Close menu"` / `"Open menu"` hardcoded English.
- No skip-to-content link before the sidebar's 18 links.

## Impact
On a phone or tablet at the counter, keyboard/switch users tab through an invisible menu before
reaching content; screen-reader users cannot tell which section they are in.

## Fix
Render the sidebar once; on mobile make the closed drawer `inert` (or use a native `<dialog>` for
the drawer), add Escape-to-close and focus return, `aria-expanded` on the menu button,
`aria-label` on `<nav>` and `aria-current="page"` on the active link, translated button labels, and
a skip link to `<main>`.

## Acceptance
- At 375 px width with the menu closed, Tab from the top bar goes straight into page content.
- The active nav link exposes `aria-current="page"`.
- Escape closes the open drawer and focus returns to the menu button.

## Resolution
- Commit `8cd43b8`: `AdminLayout.tsx` now renders `<aside>` once, sets `inert` on the closed mobile drawer (`isMobile && !sidebarOpen`) and on the main content wrapper while open (`isMobile && sidebarOpen`), moves focus to the close button on open and returns it to the menu button on close, closes on `Escape`, adds `aria-expanded` / `aria-controls` on the menu button, `aria-label` on `<nav>`, `aria-current="page"` on active links, a skip-to-content link (`#admin-main`), and translated `Admin.Layout.openMenu` / `closeMenu` / `skipToContent` keys in `en.ts`, `az.ts`, `ru.ts`.
