# Storefront redesign

Goal: a polished, dynamic storefront that keeps per-store theming (site_settings colors), i18n az/ru/en and x-store-id.

## Audit (test site, 375px and 1280px)
- Header and footer sit on the store's `secondary` color, but text stays dark: unreadable on a dark palette.
- Hero is a flat color block, trust cards form an uneven 2+1 grid, product cards are grey placeholders.
- Loading shows a blank page with three dots (no skeleton).
- No systematic motion.

## Plan (small PRs)
1. Contrast tokens: the theme engine derives `--secondary-foreground` and `--primary-foreground` plus on-secondary muted/border/chip tokens; `.on-secondary` scopes them for header/footer.
2. Home: hero, trust strip, categories, product cards, skeleton, reveal-on-scroll (framer-motion is already a dependency).
3. Product page.
4. Cart and checkout.

Motion rules: 150-300ms, transform/opacity only, honors `prefers-reduced-motion`.

## Blocked / Assumptions / Not verified
- Blocked: None.
- Assumptions: palette colors from site_settings stay the source of truth; only foregrounds are derived.
- Not verified: integration and E2E tiers (CI only). Visual check on the test site after Vercel redeploy.
