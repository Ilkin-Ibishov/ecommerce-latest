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
4. **Storefront screens:** chips "Hamısı" + subcategories with counts, follow the 301 to the live link in the page
   URL, menu reads `position` and leaves out categories with `product_count` 0, review form only when
   `comments/eligibility` says `ok`. Staff signed in on the storefront see hidden categories in the menu (the
   table read allows staff); the menu should read `GET /categories`. The store's own category tree query (`lib/queries/categories.ts`) still
   orders by id. Slice P merged (#318), so these can use its components; shop screens keep their current look.
5. **Storefront redesign** (#283, #284): after v1 (`docs/decisions.md`, 2026-12-13). Shop and store screens keep
   their current look; the issues wait on the owner's approval of the epic decisions.
6. **Dashboard "top categories" and related products** read `product_categories`; with one link per product they
   count each product once, so no change is needed.
