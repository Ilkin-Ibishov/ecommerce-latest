# Design note: storefront themes

Every shop picks the look of its own shop window from a set of themes, as on dukanim.az (Ilkin, 2026-12-23).
Today's design D stays the free default for all shops, a second free theme suits gift and celebration shops, and
later premium themes can be sold for extra revenue. Status: direction approved by the owner. T0 to T2 are built in the storefront themes PR (Ilkin, 2026-12-23: build it and show it on the golden-gifts test shop); T3 waits on the premium model.

## 1. What a theme is
A theme is a look, not a feature. It changes:
- **Tokens:** colours other than the accent (surface, ink, lines, sale colour), the font pair, radius scale,
  shadows, spacing density and the motion profile (durations, easing, what animates).
- **Section variants:** a small, fixed set per section: header (centred or left logo), home hero (full photo,
  split, slider), product card (photo ratio, where the price sits, quick add), category grid, footer.
- **Home preset:** which home sections show and in what order when the shop first picks the theme.

A theme never changes prices, stock, checkout steps, delivery, roles or any other business rule, and never adds
data. The owner's accent (`--primary`, `ThemeApplier`) is applied on top of every theme, so "one accent per shop,
never text colour" (`docs/rules/09-design.md`) holds in every theme. Products, banners, pages and settings stay
the same when the theme changes, so switching is instant and can be undone.

## 2. Where it lives (proposal, names to be checked against the code when built)
- A code registry of themes in the store app: one folder per theme with its manifest (id, name in az/ru/en, tier
  `free` or `premium`, preview picture, the variant it picks for each section) and its CSS block
  `body.theme-<id>` with the token values. `body.theme-d` in `artifacts/store/src/index.css` becomes the default
  theme's block with no visual change.
- `DesignScope` keeps putting the base D class on the shop admin and setup screens. On the shop window it adds the
  store's theme class. **The shop admin and the platform pages always stay design D**; themes are for customers.
- The store keeps one chosen theme id in `site_settings.storefront_theme` (`d` or `bayram`, default `d`). An unknown or no longer
  allowed id falls back to the default, so a shop never shows a broken page.
- Owners cannot upload CSS or HTML. Themes are written and tested by us, which keeps them safe, fast and
  supportable. Each theme loads only its own fonts.

## 3. The first themes
1. **Default (design D, free):** today's live look, kept and tidied from the UI/UX audit; suits any shop.
2. **Bayram (working name; free, for gift and celebration shops):** warmer surfaces, a softer serif or rounded heading font,
   larger photos, gentle motion (cards rise, a light shine on the hero), sections such as "for whom" and
   "occasions" that show only when the shop has those categories. Its id names the look, not one customer's
   industry (AGENTS.md conventions).

Exact tokens and screens for both are drawn in the design canvas first; Ilkin approves them before code.

## 4. Gift flow is a feature, not a theme
Recipient name and phone, greeting card text, "hide the price", packaging choice and a delivery date stay a
store module, off by default (`docs/rules/09-design.md`, decision 2026-11-28, parked epic #287). Any theme shows
these parts when the module is on and hides them when it is off. Bayram does not turn the module on, and a
flower or cosmetics shop on the default theme can still turn it on.

## 5. Premium themes (later)
- A theme marked `premium` is listed in the picker with a lock and a live preview on the shop's own products.
- Two ways to sell it, Ilkin to choose before premium work starts: included in a plan (as own domain is in Pro,
  `plan-catalog.ts`), or bought per theme as an add-on billed through the same manual invoice flow
  (`docs/rules/07-plans-and-trial.md`).
- When a shop loses the right to a premium theme (downgrade, unpaid), its shop window falls back to the default
  theme; its content is untouched and the theme comes back when paid again.

## 6. Order of work
- **T0** Move design D into the registry as the default theme. No visual change; existing tests stay green.
- **T1** Theme picker in shop settings with preview, the stored theme id, fallback. One theme only.
- **T2** Bayram theme, after the canvas designs are approved.
- **T3** Premium tier and its gating, after Ilkin picks the sales model.
Every theme passes the same checks: AA contrast with any accent (`@workspace/color-contrast`), reduced motion,
phone widths, and the same screenshot and component tests as the default.

## 7. Open for Ilkin
- When T0 to T2 run (suggested: after the pilot queue clears).
- Premium model: in a plan, or a separate add-on, and its price.
- Whether shops get more choices inside a theme (for example two fonts) or only the accent, as today.
