# Design note: the "new product" page

Status: design ready (redesign board 45 `AdminProductNew`, 2026-12-10). Not built. Business rules:
`docs/business-rules.md` §2. Reference studied: dukanim.az "Yeni məhsul" page (read only, owner's test store).

## Why a full page
The owner asked for every product field on one page. The products list keeps a small "quick add" drawer for counter
staff (name, price, category, photo); its "Full form" link and the main "+ New product" button open this page.

## Layout
Left column, in order: 1 Photos · 2 Name and description (AZ/RU/EN tabs) · 3 Specs · 4 Variants and stock · 5 Search
and link. Right column: price and margin, category, brand, visibility switches, a live product card, and a "ready to
publish?" checklist with the plan's product count. A sticky footer holds "Save hidden" and "Create and publish", a
"open a new one after" checkbox, and one line that names what still blocks publishing.

## Field rules
| Field | Rule | Stored in |
|---|---|---|
| Photos | 0–10; JPG, PNG, WebP up to 10 MB, resized to 1200×1200; paste and pasted links are uploaded to our bucket; click sets the main photo | `product_images` (sort_order 0 = main) |
| Name | AZ required, 2–120 chars; RU/EN optional, storefront falls back to AZ; "copy AZ" button | `product_translations.title` |
| Short description | optional, 300 chars, shown under the price and in meta | **new**: `product_translations.short_description` |
| Description | optional; bold, italic, bullet and numbered lists, links; sanitised on save | `product_translations.description` |
| Specs | name/value rows; pasting "Name: value" lines splits them | `product_specs` |
| Price | required, > 0, two decimals, comma or dot | `products.price`, variant price defaults to it |
| Old price | optional; must be above price, else publishing is blocked; badge percent is computed | `products.original_price` |
| Purchase cost | optional, owner only; becomes the opening cost of the opening stock | `variant_costs.opening_cost` |
| Category | one; required to publish; parents can be chosen | `product_categories` (one row) |
| Brand | optional free text with suggestions from earlier brands | `products.brand` |
| Visible | default on; off = hidden: sellable at the counter, not on the storefront, not counted in the plan limit | **new**: `products.is_visible` |
| Featured / deal of the day | deal is one product at a time: setting it clears the previous one | `is_featured`, `is_deal_of_day` |
| Link | auto from the AZ name (az → latin), editable; a change keeps a redirect from the old link | `products.slug` + **new** redirect table (same as categories) |
| SEO title / description | optional, 70 / 160 chars, fallback to name + store name / short description | **new**: per translation |
| Options | up to 3; colour (palette of 21), size, or a custom name; values as chips | `product_option_types`, `product_option_values` |
| Variants | cartesian product, max 100; price, SKU (base SKU + -01…), barcode (scan or generate), opening qty, low-stock level | `product_variants`, `variant_barcodes`, `variant_option_values` |
| No options | one default variant: SKU, barcode, unit (pcs, kg, m, l) | `product_variants` (`is_default`) |
| Track stock | default on; off for services and made-to-order items | `product_variants.track_stock` |

## Saving
- Draft autosaves in the browser only (no server draft row). "Save hidden" creates the product with `is_visible =
  false`. "Create and publish" creates it visible.
- One API call creates the product, translations, images, specs, options, variants, barcodes, costs and the opening
  stock movements in one transaction. A failure creates nothing.
- After saving: success banner with "print barcode labels", "view on storefront" and "add another".
