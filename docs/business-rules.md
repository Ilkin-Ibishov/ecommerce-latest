# Business rules (the project's bible)

The single place for how the shop works as a business. When a business rule is decided or changed, add it here
and point to the code that enforces it. Technical state lives in `STATUS.md`, decisions about the project in
`decisions.md`.

## Selling at a price different from the list price

Small shops often sell an item above the list price (the seller reads the customer and takes a better margin)
or a little below it to close a sale. The app supports this.

- **Where:** the counter (till) screen. Each non-bundle line has an editable unit price, with the list price
  and the difference shown beside it. Online storefront orders never accept a price from the customer: the
  server prices them (`place_order`).
- **Who:** an owner or staff session. No minimum price: owner decision 2026-12-09, selling below cost
  is allowed and never blocked. The price must be 0 or more, with at most two decimals.
- **What is stored:** each sale line keeps both `list_unit_price` (catalogue price at sale time) and
  `charged_unit_price` (what the customer paid), plus the cashier on the sale. `price_mismatch` is set when
  they differ.
- **Reports:** revenue and margin use the price actually charged (`net_line_total`), so margin against cost is
  real, not the list margin.
- **Visibility:** the owner sees the `price_mismatch` flag (inbox and counter sales list); staff do not see
  owner-only flags.
- **Bundles:** bundle lines keep the bundle's pricing; the seller cannot edit their price.
- **Discounts are separate:** the owner discount on the whole sale is a different tool (owner only).
