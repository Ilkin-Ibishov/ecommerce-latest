# Satio

Satio is a multi-tenant platform for small retail shops in Azerbaijan. A platform owner hosts independent stores. Each shop has a customer storefront, a shop admin, and a courier view for assigned deliveries.

House rules: `AGENTS.md`. Business rules: `docs/business-rules.md` (read only the sections the task needs). Current state: `docs/STATUS.md` (confirm its SHA matches `origin/main` before trusting it).

## Surfaces

- Platform: landing and store sign-up (`satio.website` in production, `test.satio.website` on `main`).
- Storefront: browse, cart, checkout, order tracking. Languages: `docs/rules/08-language-and-copy.md`.
- Shop admin: catalog, stock, counter till, orders, money, staff and settings.
- Courier: assigned deliveries only.

Code layout and commands: `AGENTS.md`.
