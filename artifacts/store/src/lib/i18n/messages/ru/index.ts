import type { MessageSchema } from "../schema";
import core from "./core";
import catalog from "./catalog";
import account from "./account";
import platform from "./platform";
import adminInventory from "./admin/inventory";
import adminCatalog from "./admin/catalog";
import adminContent from "./admin/content";
import adminLayout from "./admin/layout";
import adminCounter from "./admin/counter";
import adminSales from "./admin/sales";
import adminSettings from "./admin/settings";
import adminProcurement from "./admin/procurement";
import adminCourier from "./admin/courier";
import adminStockLoss from "./admin/stock-loss";
import adminPlan from "./admin/plan";
import adminOrderDesk from "./admin/order-desk";
import adminGiftBoxes from "./admin/gift-boxes";
import adminReturns from "./admin/returns";
import adminCash from "./admin/cash";
import adminMoney from "./admin/money";
import adminSellUi from "./admin/sell-ui";
import adminDelivery from "./admin/delivery";
import adminShell from "./admin/shell";
import delivery from "./delivery";
import signIn from "./sign-in";
import adminStockUi from "./admin/stock-ui";
import storeBuy from "./store-buy";
import storeBrowse from "./store-browse";
import storeChrome from "./store-chrome";

// Typed against the az schema so a key missing from this locale is a typecheck error,
// not a raw key rendered in the UI.
const ru: MessageSchema = {
  ...core, ...catalog, ...account, ...platform, ...delivery, ...signIn, ...storeBuy, ...storeBrowse, ...storeChrome,

  Admin: { ...adminInventory, ...adminCatalog, ...adminContent, ...adminLayout, ...adminCounter, ...adminSales, ...adminSettings, ...adminProcurement, ...adminCourier, ...adminStockLoss, ...adminPlan, ...adminOrderDesk, ...adminGiftBoxes, ...adminDelivery, ...adminCash, ...adminReturns, ...adminMoney, ...adminShell, ...adminSellUi, ...adminStockUi },
};

export default ru;
