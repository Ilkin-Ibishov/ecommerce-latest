import { productsRouter } from "./products-router";
// Order matters: products-bulk (literal /admin/products/bulk*) must be
// registered before products-write (/:id routes), or `:id` shadows it.
import "./products-upload";
import "./products-list";
import "./products-create";
import "./products-import";
import "./products-bulk";
import "./products-status";
import "./products-write";
import "./products-pricing";
import "./products-duplicate";

export { mapAdminProductRow, type AdminProductListItem } from "./products-list";

export default productsRouter;
