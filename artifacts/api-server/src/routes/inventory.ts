import { router } from "./inventory-shared";
// Order matters: the modules register their routes on the shared router in this order.
import "./inventory-scan";
import "./inventory-options";
import "./inventory-options-rename";
import "./inventory-variants";
import "./inventory-variant-update";
import "./inventory-variant-lifecycle";
import "./inventory-variant-delete";
import "./inventory-stock-adjust";

export default router;
