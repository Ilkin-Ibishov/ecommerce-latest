import { router } from "./pages-shared";
// Order matters: the modules register their routes on the shared router in this order.
import "./pages-public";
import "./pages-admin-read-create";
import "./pages-admin-write";
import "./pages-translations";

export default router;
