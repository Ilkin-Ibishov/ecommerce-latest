# §9. Design

D decided · B built · P proposed (needs the owner's yes) · O open. `[delegated …]` = Claude decided for the owner;
counts as D, the owner may veto. Sources in brackets. Index: `docs/business-rules.md`.

- D Base theme "D": one font family, the owner picks one accent colour, the accent fills but is never text
  colour, text and prices are ink, radius 6/10/16, no card shadows [design 2026-12-09]. B in M1 (#289).
- D All surfaces (shop window, shop admin, platform) follow design "D" from the canvas. Font is **Geologica**
  (300–700), replacing Inter [owner 2026-12-15].
- B New shop screens use the base parts in `artifacts/store/src/components/ui/` (field, inputs, checkbox, switch,
  segmented choice, notice, money). Amounts read "12.50 AZN", two decimals, a missing amount "—" [delegated 2026-12-13].
- O The focus ring is the store's accent colour, so a pale accent gives a faint ring. A fix changes the look (#320).
- D Gift is a module, off by default. The base storefront has nothing gift-related [design 2026-12-09].
- D Per-store-type theme packs (gift, campaign, premium) are parked.
