import { router } from "./product-images-shared";
// Order matters: the modules register their routes on the shared router in this order.
import "./product-images-crud";
import "./product-images-barcode";
import "./product-images-upload";
import "./product-images-manage";

export default router;
