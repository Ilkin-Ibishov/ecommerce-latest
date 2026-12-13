# S12 open items

What is left of slice S12 after S12a (catalog backend, `docs/archive/tasks/s12-catalog-backend.md`). Each item has
its place; nothing here waits on an owner question unless it says so.

1. **S12b, after #312 merges:** one category per product (design note §2 rule 2). Unique index on
   `product_categories(product_id)`, collapse the 3 products on the test project that have more than one category
   (keep the first), import uses the first category of a cell and warns (#270), product form sends one category.
   Products without a category (7492 on the test project) stay allowed until the owner assigns them; the admin
   shows the count (rule 2 data note).
2. **S12b:** sellers create and edit products (roles table §2) without seeing cost or changing list prices. Waits
   for #312, which changes the product write routes.
3. **Admin screens:** category order (drag), Aktiv/Gizli switch, delete with a "move products to" picker (the API
   answers 409 until it exists), missing-translation flags (rule 8), 800×800 image check (rule 9), review
   moderation tabs (waiting, approved, hidden) using `GET /admin/comments`. Today `CommentsPage` reads reviews
   with the browser key, so a seller sees no waiting reviews, and its "pending" filter also lists hidden ones; the
   new tabs fix both. Until then `CategoriesPage` cannot delete a category that has products (409).
4. **Storefront screens:** chips "Hamısı" + subcategories with counts, follow the 301 to the live link in the page
   URL, menu reads `position` and leaves out categories with `product_count` 0, review form only when
   `comments/eligibility` says `ok`. Staff signed in on the storefront see hidden categories in the menu (the
   table read allows staff); the menu should read `GET /categories`. The store's own category tree query (`lib/queries/categories.ts`) still
   orders by id. Slice P merged (#318), so these can use its components; shop screens keep their current look.
5. **Storefront redesign** (#283, #284): unblocked by P (#318).
6. **Dashboard "top categories" and related products** read `product_categories`; revisit with item 1.
