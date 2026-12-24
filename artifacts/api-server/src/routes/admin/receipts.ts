import { router } from "./receipts-shared";
// Order matters: the modules register their routes on the shared router in this order.
import "./receipts-list";
import "./receipts-detail";
import "./receipts-update";
import "./receipts-post";
import "./receipts-copy";

export default router;
