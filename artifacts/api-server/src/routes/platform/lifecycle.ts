import { router } from "./lifecycle-shared";
// Order matters: the modules register their routes on the shared router in this order.
import "./lifecycle-create-activate";
import "./lifecycle-status";
import "./lifecycle-subscription-plan";

export { SubscriptionStatusUpdateSchema, AssignPlanSchema, CreateStoreSchema } from "./lifecycle-shared";
export default router;
