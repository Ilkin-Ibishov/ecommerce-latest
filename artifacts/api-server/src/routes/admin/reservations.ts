import { router } from "./reservations-shared";
// Order matters: the modules register their routes on the shared router in this order.
import "./reservations-list";
import "./reservations-aged-create";
import "./reservations-payment-fulfil";
import "./reservations-release-price";

export default router;
