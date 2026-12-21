import { Router, type IRouter } from "express";
import { isProductionRuntime } from "../lib/runtime-env";
import healthRouter from "./health";
import authRouter from "./auth";
import authPasswordRouter from "./auth-password";
import ordersRouter from "./orders";
import couponsRouter from "./coupons";
import adminRouter from "./admin";
import wishlistRouter from "./wishlist";
import commentsRouter from "./comments";
import cartRouter from "./cart";
import bootstrapRouter from "./bootstrap";
import devRouter from "./dev";
import searchRouter from "./search";
import productsRouter from "./products";
import bannersRouter from "./banners";
import categoriesRouter from "./categories";
import profileRouter from "./profile";
import profileAddressesRouter from "./profile-addresses";
import siteSettingsRouter from "./site-settings";
import pagesRouter from "./pages";
import productImagesRouter from "./product-images";
import platformRouter from "./platform";
import storeMetricsRouter from "./store-metrics";
import sizeGuidesRouter from "./size-guides";
import brandsPublicRouter from "./brands-public";
import inventoryRouter from "./inventory";
import storeByHostRouter from "./store-by-host";
import publicSignupRouter from "./public-signup";
import seoRouter from "./seo";
import deliveryRouter from "./delivery";
import courierRouter from "./courier";

import { storefrontOrderGate } from "../middlewares/billingGate";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(authPasswordRouter);
router.use(profileRouter);
router.use(profileAddressesRouter);
// S15 pause gate runs before the order route (design note s15-plans-and-trial §6).
router.post("/orders", storefrontOrderGate);
router.use(ordersRouter);
router.use(couponsRouter);
router.use(deliveryRouter);
router.use(courierRouter);
router.use(adminRouter);
router.use(inventoryRouter);
router.use(wishlistRouter);
router.use(commentsRouter);
router.use(cartRouter);
router.use(bootstrapRouter);
router.use(productsRouter);
router.use(searchRouter);
router.use(bannersRouter);
router.use(brandsPublicRouter);
router.use(categoriesRouter);
router.use(siteSettingsRouter);
router.use(pagesRouter);
router.use(productImagesRouter);
router.use(storeMetricsRouter);
router.use(sizeGuidesRouter);
router.use(platformRouter);
router.use(storeByHostRouter);
router.use(seoRouter);
router.use(publicSignupRouter);

// Dev/test routes — only active outside production
if (!isProductionRuntime()) {
  router.use(devRouter);
}

export default router;
