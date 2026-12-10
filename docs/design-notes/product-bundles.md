# Design note: bundles sold as products ("Dəst", gift boxes)

Status: analysis and design ready (2026-12-10), not built. Owner request: a shop sells a box as one product, made of
several products, for example a "Birthday box" with a teddy bear, a perfume and flowers. Design: redesign boards 45
(type switch on the new-product page), 46 (the same page set to a bundle) and 47 (storefront bundle page, cart and
order line). Rules: `docs/business-rules.md` §2 and §3.

## 1. What exists today
- M3 built a **counter-only bundle**: `bundles` (name, `bundle_price`, `is_active`) and `bundle_lines` (variant,
  whole quantity). At the till a bundle adds its lines as normal lines tagged `bundle_id`; each line posts its own
  `counter_sale` movement; the difference to `bundle_price` is a `bundle_discount` (≥ 0). Removing a tagged line drops
  the discount. Owner writes, staff read (`routes/admin/bundles.ts`, `admin_save_bundle`).
- The M3 decision (§16.6, archived): boxes sit on the shelf one or two days, so there is **no assembled stock**; the
  parts stay "loose" until the box sells. The roadmap keeps real assembly and a customer-built box for later.
- Missing: a bundle has no photos, description, category, link or storefront page; it cannot be ordered online; it
  is not in search, reports or the product list.

## 2. Who needs it and why
- Gift shops (our second prospect) sell ready boxes: birthday, 8 March, newborn, corporate. The box is what the
  customer searches for and shares; the parts are what the shop counts.
- Home and cosmetics shops sell sets: "coffee set for 4", "care set". Same model.
- Value for the owner: one price for the box, stock of every part still correct, margin of the box visible.

## 3. Decisions (delegated 2026-12-10)
| # | Question | Decision | Why |
|---|---|---|---|
| 1 | Is a bundle a product? | **Yes.** A product of type *bundle*: photos, names in 3 languages, description, category, link, SEO, visibility, featured, all like a normal product. Created on the same new-product page with a type switch. | The customer and the storefront see one product. One page for the owner. |
| 2 | Does the box have its own stock? | **No.** "Can be made" = the smallest of (available of a part ÷ quantity in the box). Parts that do not track stock (services, flowers made to order) do not limit it. | Keeps §16.6: one unit is counted in one place. |
| 3 | What leaves stock on a sale? | Each part posts its own movement (online sale or counter sale), tagged with the bundle. Online orders reserve the parts. | Same ledger as today. |
| 4 | Price | Owner sets one price. If it is **below** the sum of the parts, the card shows the sum struck through and the saving. If it is **above**, the page offers to add the difference as a "Packing" service line, so the parts' prices still add up. | The counter rule `bundle_discount ≥ 0` stays true; no hidden markup. |
| 5 | Cost and margin | Cost of the box = sum of the parts' current average cost × quantity. Margin shown live on the page. | Uses the existing WAC. |
| 6 | Revenue per part | The box price is split over the parts by their list prices (rounded to 0.01, remainder on the most expensive line). | Product reports and returns need a price per part. |
| 7 | Choices inside a box (customer picks the bear's colour) | **Not in v1.** The owner picks one variant per part; for a second colour he makes a second box or a box with variants later. | Roadmap: the configurable builder waits for a customer asking for it. |
| 8 | Box inside a box | Not allowed. | Avoids loops and double discounts. |
| 9 | Limits | 2 to 20 parts, whole quantities 1–99, a part appears once. | Matches the API's current checks. |
| 10 | A part is deleted or hidden | Deleted: the box is hidden and the owner sees "a part was deleted, replace it". Hidden part: the box still sells (the part is sold through the box). | A box must never sell something that does not exist. |
| 11 | A part runs out | The box shows "Out of stock" by itself; the owner sees which part limits it. | No manual work. |
| 12 | Counter | Scanning the box's barcode or searching its name adds the parts as tagged lines, as today. The seller may swap a part; the bundle discount then disappears (current rule). | Keeps M3 behaviour. |
| 13 | Returns | Per part, at its split price (rule 6), with the normal return rules; returning the whole box returns every part. | Same returns screen. |
| 14 | Plan limit | A bundle counts as one product. | It is one product on the storefront. |
| 15 | Order, packing slip, courier | Order and receipt show one line for the box with its parts under it; the packing slip lists the parts to pick. | The packer needs the parts; the customer needs the box. |

## 4. Data (proposal for the build)
- `products.kind` (`single` | `bundle`, default `single`).
- Link the existing `bundles` row to its product: `bundles.product_id` unique, or move `bundle_lines` to the bundle
  product's default variant. The builder chooses; one source of truth for the parts list.
- The bundle product has one default variant with `track_stock = false` and its own SKU and barcode (for the till).
- Order lines: one line for the box plus child lines per part with the split price, or one line with a parts list
  in the order snapshot. Either way stock posts per part.

## 5. Screens
- **Board 45/46, new product, "Bundle" type:** a type switch at the top. Section 4 becomes "What is in the box":
  search the catalogue, add parts, set quantities, see each part's stock and price, the sum, the cost, and "can be
  made: N boxes (limited by …)". Price card shows the saving or offers the packing line. Checklist requires two parts.
- **Board 47, storefront:** bundle page with "What is in the box" (photos, names, quantities), the saving, stock in
  boxes; cart and order line show the box with its parts.
- Products list: a "Bundle" mark and "can be made" instead of on-hand.

## 6. Risks
- A part's price changes and the box becomes more expensive than its parts: the box page and product list warn the
  owner; the price is never changed silently.
- Flowers and other perishables: usually `track_stock = false`, so they never block a box. The owner must know that
  such a box sells even when there are no flowers; the page says so next to that part.
- Pre-assembled boxes kept for weeks break the "loose parts" assumption (stocktake differences on parts). Signal to
  revisit real assembly, already on the roadmap.
