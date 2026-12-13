# S12 open items

What is left of slice S12 after S12a (catalog backend, `docs/archive/tasks/s12-catalog-backend.md`). Each item has
its place; nothing here waits on an owner question unless it says so.

1. **Done in S12b:** one category per product (database, API, product form, import with `Main > Sub` and a warning
   for extra categories). Still open: the admin shows the count of products without a category (7492 on the test
   project), part of item 3, and the product form lists subcategories by their own name, not as "Main > Sub"
   (the form's category read has no parent; part of item 3). S12b audit: a store with no categories now sees an
   empty state with a link to the Categories page; a plain name in the import goes to a main category first.
2. **Sellers create and edit products** (roles table §2) without seeing cost or changing list prices. Not done in
   S12: it changes who may call every product route and what the product reads hide, so it needs its own slice
   with the roles owner (S2 follow-up).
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
6. **Dashboard "top categories" and related products** read `product_categories`; with one link per product they
   count each product once, so no change is needed.
