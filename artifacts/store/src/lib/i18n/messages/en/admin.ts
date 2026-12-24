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
import adminMoneyV2 from "./admin/money-v2";
import adminSellUi from "./admin/sell-ui";
import adminDelivery from "./admin/delivery";
import adminDeliverySlots from "./admin/delivery-slots";
import adminGiftOrders from "./admin/gift-orders";
import adminShell from "./admin/shell";
import adminStockUi from "./admin/stock-ui";
import adminTeam from "./admin/team";
import adminAuditSentences from "./admin/audit-sentences";
import adminAuditFeed from "./admin/audit-feed";

const enAdmin = {
  ...adminInventory,
  ...adminCatalog,
  ...adminContent,
  ...adminLayout,
  ...adminCounter,
  ...adminSales,
  ...adminSettings,
  ...adminProcurement,
  ...adminCourier,
  ...adminStockLoss,
  ...adminPlan,
  ...adminOrderDesk,
  ...adminGiftBoxes,
  ...adminDelivery,
  ...adminDeliverySlots,
  ...adminGiftOrders,
  ...adminCash,
  ...adminReturns,
  ...adminMoney,
  ...adminMoneyV2,
  ...adminShell,
  ...adminSellUi,
  ...adminStockUi,
  ...adminTeam,
  ...adminAuditSentences,
  ...adminAuditFeed,
};

export default enAdmin;
