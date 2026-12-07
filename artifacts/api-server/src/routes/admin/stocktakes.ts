import { router } from "./stocktakes-shared";
// Order matters: the modules register their routes on the shared router in this order.
import "./stocktakes-crud";
import "./stocktakes-update";
import "./stocktakes-resolve";
import "./stocktakes-post";

export default router;
