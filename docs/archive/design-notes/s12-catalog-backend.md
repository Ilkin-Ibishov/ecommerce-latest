# S12a design note: catalog backend

Spec: `docs/archive/tasks/s12-catalog-backend.md`.

## Database (migrations 20261213231200 to 20261213232000)
- `categories.position` (int, 0 or more), `is_active` (default true), `previous_slugs` (text[]). Existing rows are
  numbered by slug within each parent. Old links live on the row, not in a new table, so store scoping, export and
  RLS need no new entries.
- `private.category_is_visible(id)`: active, and the main category active. SECURITY DEFINER in the private schema
  because a policy on `categories` cannot read `categories` again (42P17); same pattern as
  `private.public_variant_availability()`. The "Categories: public read" policy uses it; owners and sellers keep
  reading every row of their store.
- `admin_save_category` gains `p_is_active` and `p_position` (NULL keeps the current value). A new category, or one
  moved to another parent, goes last. A link change keeps the old link; a link that becomes live is removed from
  every other category's old links.
- `admin_reorder_categories(parent, ids)`: every sibling exactly once (ST200), positions 0..n-1.
- `admin_delete_category(id, target)`: ST203 with products and no target, ST201 target is itself, ST202 target not
  in the store. Moves links (a product already in the target keeps one), size guides, coupon category scopes;
  promotes subcategories (last among main categories). Returns the counts.
- `comments.moderated_at` and `moderated_by`: NULL means waiting; hidden is moderated and not approved. Unique
  (store, customer, product). Trigger `trg_comments_never_edited`: a new review starts held (ST205); text, rating,
  author, product, store and date never change (ST204). The client insert policy is dropped; reviews come through
  the API, which checks `customer_can_review()` (delivered order of this store with a line for the product or one
  of its variants).

## API
- `POST`, `PATCH /admin/categories`: owner or seller, Azerbaijani name required, `is_active` and `position`.
- `PUT /admin/categories/reorder`: owner or seller. `DELETE /admin/categories/:id` with optional body `move_to`:
  owner only, through the RPC.
- `GET /api/categories`: visible categories in order with `product_count` (a main category includes its
  subcategories). `GET /api/categories/:slug/products`: rules 4 and 5, `sub` filter, 301 for an old link.
- Sitemap leaves hidden categories out.
- `GET /api/products/:id/comments/eligibility`, `POST /api/products/:id/comments` (404, 403, 409).
- `GET /admin/comments?status=`, `PATCH` sets `moderated_at`/`by`: owner or seller. `DELETE`: owner.
- S12 error codes ST200 to ST205 are mapped in `routes/admin/categories-shared.ts`, not in `db-error.ts`, so this
  slice does not touch a file that #312 also changes.

## Choices
- Visible product means price above 0, as the storefront already uses; there is no hidden-product column yet.
- The API filters visibility itself because its service-role reads bypass RLS.
