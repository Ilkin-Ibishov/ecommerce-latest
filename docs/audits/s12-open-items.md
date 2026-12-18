# S12 open items

What is left of slice S12 after S12a (catalog backend, `docs/archive/tasks/s12-catalog-backend.md`). Each item has
its place; nothing here waits on an owner question unless it says so.

1. **Done in S12b:** one category per product (database, API, product form, import with `Main > Sub` and a warning
   for extra categories). The leftovers (uncategorized count, "Main > Sub" in the product form) are done in S12c.
2. **Sellers create and edit products** (roles table §2): moved to after v1 (`docs/decisions.md`, 2026-12-13).
   The pilot shops' feedback decides it. Until then only the owner adds and edits products.
3. **Done in S12c** (`docs/archive/tasks/s12c-admin-screens.md`): category order with arrows, Aktiv/Gizli switch,
   delete with a "move products to" picker, missing-translation flags, 800×800 image warning, product counts with
   subcategories, uncategorized count, "Main > Sub" in the product form, review tabs (waiting, approved, hidden)
   through `GET /admin/comments` with text search. Left: drag-and-drop order (arrows chosen instead, decisions row).
4. **Done in S12d** (`docs/archive/tasks/s12d-storefront-screens.md`): chips "Hamısı" + subcategories with counts,
   an old link moves to the live one in the address bar, the menu, the Categories page, the home page section and the
   products filter read `GET /categories` (position order, hidden and empty categories left out), the breadcrumb tree
   reads in position order, and the review form shows only when `comments/eligibility` says `ok`.
5. **Storefront redesign** (#283, #284): after v1 (`docs/archive/decisions-superseded.md`, 2026-12-13, since replaced by design D in v1). Shop and store screens keep
   their current look; the issues wait on the owner's approval of the epic decisions.
6. **Dashboard "top categories" and related products** read `product_categories`; with one link per product they
   count each product once, so no change is needed.
