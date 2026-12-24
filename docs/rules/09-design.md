# §9. Design

Status letters and sources: `docs/business-rules.md`.

- D Base theme "D": one font family, the owner picks one accent colour, the accent fills but is never text
  colour, text and prices are ink, radius 6/10/16, no card shadows [design 2026-12-09]. B in M1 (#289).
- D All surfaces (shop window, shop admin, platform) follow design "D" from the canvas. Font is **Geologica**
  (300–700), replacing Inter [owner 2026-12-15].
- B New shop screens use the base parts in `artifacts/store/src/components/ui/` (field, inputs, checkbox, switch,
  segmented choice, notice, money). Amounts read "12.50 AZN", two decimals, thousands grouped by a no-break space ("11 357.50 AZN", 2026-12-24), a missing amount "—" [delegated 2026-12-13].
- O The focus ring is the store's accent colour, so a pale accent gives a faint ring. A fix changes the look (#320).
- D Gift is a module, off by default. The base storefront has nothing gift-related [design 2026-12-09].
- D Each shop picks its shop window theme from a set; design D is the free default for all, a gift and
  celebration theme comes next, premium themes may be sold later. A theme changes look only (tokens, section
  variants), never business rules; the shop admin always stays D; the gift flow stays a module, not a theme
  [Ilkin 2026-12-23]. Plan: `docs/design-notes/storefront-themes.md`. Replaces "theme packs are parked".
  B Default and Bayram, picked in Settings › Look (`site_settings.storefront_theme`).
