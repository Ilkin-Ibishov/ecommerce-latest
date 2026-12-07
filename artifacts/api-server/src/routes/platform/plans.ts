import { router } from "./plans-shared";
// Order matters: the modules register their routes on the shared router in this order.
import "./plans-list-create";
import "./plans-edit";
import "./plans-archive-delete";

export default router;
