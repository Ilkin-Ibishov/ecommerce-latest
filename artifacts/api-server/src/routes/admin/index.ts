import { Router, type IRouter } from "express";
import { platformStatus } from "../../middlewares/platformStatus";
import { adminSaleGate } from "../../middlewares/billingGate";
import products from "./products";
import banners from "./banners";
import brandsManagement from "./brands-management";
import orders from "./orders";
import manualOrders from "./manual-orders";
import locationLink from "./location-link";
import orderAddress from "./order-address";
import orderEdit from "./order-edit";
import orderCallsTransfers from "./order-calls-transfers";
import courierUnits from "./courier-units";
import deliveryMethods from "./delivery-methods";
import orderCourier from "./order-courier";
import deliverySteps from "./delivery-steps";
import orderCarrier from "./order-carrier";
import orderHandoff from "./order-handoff";
import orderAttempts from "./order-attempts";
import courierReassign from "./courier-reassign";
import categories from "./categories";
import coupons from "./coupons";
import whatsapp from "./whatsapp";
import whatsappSettings from "./whatsapp-settings";
import users from "./users";
import userPasswords from "./user-passwords";
import settings from "./settings";
import comments from "./comments";
import usage from "./usage";
import trial from "./trial";
import plan from "./plan";
import domain from "./domain";
import onboarding from "./onboarding";
import suppliers from "./suppliers";
import receipts from "./receipts";
import receiptLines from "./receipt-lines";
import margins from "./margins";
import lossReport from "./loss-report";
import stocktakes from "./stocktakes";
import stocktakeLines from "./stocktake-lines";
import reservations from "./reservations";
import counterLookup from "./counter-lookup";
import counterSales from "./counter-sales";
import counterCustomers from "./counter-customers";
import counterSettings from "./counter-settings";
import bundles from "./bundles";
import giftBoxes from "./gift-boxes";
import giftBoxBatches from "./gift-box-batches";
import returns from "./returns";
import inventorySignals from "./inventory-signals";
import inbox from "./inbox";
import me from "./me";
import dashboard from "./dashboard";
import cashBox from "./cash-box";
import cashMovements from "./cash-movements";
import courierHandovers from "./courier-handovers";
import money from "./money";
import bank from "./bank";
import barcodes from "./barcodes";

const router: IRouter = Router();

// Wire platform-status gate on /admin routes only (API-012):
// - GET/HEAD/OPTIONS → admin_read (allowed while suspended)
// - POST/PUT/PATCH/DELETE → admin_write (blocked while suspended)
// Scoped to "/admin" so routers mounted after adminRouter in routes/index.ts
// (cart, wishlist, comments, products, platform, etc.) never inherit the admin gate.
router.use("/admin", (req, res, next) => {
  const method = req.method.toUpperCase();
  const isRead = method === "GET" || method === "HEAD" || method === "OPTIONS";
  const gate = platformStatus(isRead ? "admin_read" : "admin_write");
  gate(req, res, next);
});

// S15 pause gate: a paused store takes no new till sales, reservations or phone orders (S9) (design note s15-plans-and-trial §6).
router.use(adminSaleGate);

// Usage route (GET only, admin_read gated) — registered before param routes
router.use(usage);
router.use(trial);
router.use(plan);
router.use(domain);
router.use(onboarding);
router.use(products);
router.use(banners);
router.use(brandsManagement);
router.use(manualOrders);
router.use(locationLink);
router.use(orderAddress);
router.use(orders);
router.use(orderEdit);
router.use(orderCallsTransfers);
router.use(courierUnits);
router.use(deliveryMethods);
router.use(orderCourier);
router.use(deliverySteps);
router.use(orderCarrier);
router.use(orderHandoff);
router.use(orderAttempts);
router.use(courierReassign);
router.use(categories);
router.use(coupons);
router.use(whatsapp);
router.use(whatsappSettings);
router.use(users);
router.use(userPasswords);
router.use(settings);
router.use(comments);
router.use(suppliers);
router.use(receipts);
router.use(receiptLines);
router.use(margins);
router.use(lossReport);
router.use(stocktakes);
router.use(stocktakeLines);
router.use(reservations);
router.use(counterLookup);
router.use(counterSales);
router.use(counterCustomers);
router.use(counterSettings);
router.use(bundles);
router.use(giftBoxes);
router.use(giftBoxBatches);
router.use(returns);
router.use(inventorySignals);
router.use(inbox);
router.use(me);
router.use(dashboard);
router.use(cashBox);
router.use(cashMovements);
router.use(courierHandovers);
router.use(money);
router.use(bank);
router.use(barcodes);

export default router;
