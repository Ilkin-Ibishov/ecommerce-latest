import { Link } from "wouter";
import { Printer } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { getAllowedNextStatuses } from "@/lib/order-status";
import { orderStockNoticeKey } from "./order-detail/stock-notice";
import { STATUS_COLORS } from "./order-detail/constants";
import { getStatusLabelFactory } from "./order-detail/status-label";
import { useOrderDetail } from "./order-detail/useOrderDetail";
import { useOrderNotifications } from "./order-detail/useOrderNotifications";
import { OrderSummaryCards } from "./order-detail/OrderSummaryCards";
import { OrderStatusPanel } from "./order-detail/OrderStatusPanel";
import { OrderNotesPanel } from "./order-detail/OrderNotesPanel";
import { OrderNotificationsPanel } from "./order-detail/OrderNotificationsPanel";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { Notice } from "@/components/ui/notice";
import { useOrderDesk } from "./order-detail/useOrderDesk";
import { OrderMarkNotices } from "./order-detail/OrderMarkNotices";
import { OrderCallsPanel } from "./order-detail/OrderCallsPanel";
import { OrderTransfersPanel } from "./order-detail/OrderTransfersPanel";
import { OrderEditPanel } from "./order-detail/OrderEditPanel";
import { OrderCourierPanel } from "./order-detail/OrderCourierPanel";

const RETURN_STATUSES = new Set(["delivered", "cancelled", "refused_at_delivery"]);

export default function OrderDetailPage({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const getStatusLabel = getStatusLabelFactory(t);
  const {
    apiError, order, loading, loadError, loadOrder, newStatus, setNewStatus, saving, saved, error, setError,
    deliveryFeeInput, setDeliveryFeeInput, feeSaving, feeSaved, adminNotes, setAdminNotes, notesSaving, notesSaved,
    handleSaveStatus, handleSaveFee, handleSaveNotes, refused, setRefused,
  } = useOrderDetail(id);
  // S9: sellers work the order desk; status, fee, notes and the message log stay the owner's.
  const { isAdmin, loading: roleLoading } = useAdminRole();
  const notif = useOrderNotifications({ id, saved, feeSaved, setError, apiError, enabled: isAdmin && !roleLoading });
  const desk = useOrderDesk(id, () => void loadOrder(true));
  const linked = new URLSearchParams(window.location.search).get("linked") === "1";

  if (loading) return <div className="text-muted-foreground">{t("Admin.Common.loading")}</div>;
  if (loadError) return (
    <div className="space-y-4">
      <Link href="/admin/orders" className="text-sm text-muted-foreground hover:text-foreground">{t("Admin.OrderDetail.backToOrders")}</Link>
      <div role="alert" className="bg-destructive/10 text-destructive text-sm px-4 py-3 rounded-lg flex items-center justify-between gap-4">
        <span>{loadError}</span>
        <button
          type="button"
          onClick={() => void loadOrder()}
          className="px-3 py-1 rounded-md border border-border bg-background text-foreground text-xs font-medium hover:bg-muted transition shrink-0"
        >
          {t("Admin.Common.retry")}
        </button>
      </div>
    </div>
  );
  if (!order) return (
    <div className="space-y-4">
      <Link href="/admin/orders" className="text-sm text-muted-foreground hover:text-foreground">{t("Admin.OrderDetail.backToOrders")}</Link>
      <p className="text-muted-foreground">{t("Admin.OrderDetail.notFound")}</p>
    </div>
  );

  const statusClass = STATUS_COLORS[order.status] ?? "bg-gray-500/20 text-gray-400";
  const allowedNextStatuses = getAllowedNextStatuses(order.status);
  const selectableStatuses = [order.status, ...allowedNextStatuses];
  const isTerminalStatus = allowedNextStatuses.length === 0;
  const stockNoticeKey = orderStockNoticeKey(order, newStatus);

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Header */}
      <div className="flex items-center gap-3 flex-wrap">
        <Link href="/admin/orders" className="text-muted-foreground hover:text-foreground text-sm no-print">{t("Admin.OrderDetail.backToOrders")}</Link>
        <h1 className="text-2xl font-bold">{t("Admin.OrderDetail.orderTitle").replace("{id}", order.id.slice(0, 8).toUpperCase())}</h1>
        <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${statusClass}`}>
          {getStatusLabel(order.status)}
        </span>
        <button
          onClick={() => window.print()}
          className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-sm text-muted-foreground hover:bg-muted transition no-print"
        >
          <Printer size={14} /> {t("Admin.OrderDetail.print")}
        </button>
        {/* S11: a delivered order takes a return; a cancelled or refused one can send a transfer back. */}
        {RETURN_STATUSES.has(order.status) && (
          <Link href={`/admin/returns/new?order=${order.id}`} className="rounded-lg border border-border px-3 py-1.5 text-sm no-print hover:bg-muted">
            {t("Admin.Returns.returnAction")}
          </Link>
        )}
      </div>

      {/* Print-only store header */}
      <div className="hidden print:block border-b pb-4 mb-4">
        <p className="text-lg font-bold">{t("Admin.OrderDetail.deliveryReceipt")}</p>
        <p className="text-sm text-gray-500">{new Date(order.created_at).toLocaleDateString(locale, { year: "numeric", month: "long", day: "numeric" })}</p>
      </div>

      {error && <div role="alert" className="bg-destructive/10 text-destructive text-sm px-4 py-3 rounded-lg no-print">{error}</div>}

      {linked && <Notice tone="info" className="no-print">{t("Admin.OrderDesk.customerLinked")}</Notice>}
      <OrderMarkNotices mark={desk.mark} total={Number(order.total_azn)} />
      {desk.loadError && <Notice tone="danger" className="no-print">{desk.loadError}</Notice>}

      <OrderSummaryCards order={order} />

      <OrderCourierPanel order={order} onChanged={() => void loadOrder(true)} />
      <OrderEditPanel order={order} onSaved={() => { void loadOrder(true); void desk.reload(); }} />
      <OrderCallsPanel status={order.status} calls={desk.calls} logCall={desk.logCall} />
      <OrderTransfersPanel
        status={order.status}
        transfers={desk.transfers}
        isOwner={isAdmin}
        recordTransfer={desk.recordTransfer}
        voidTransfer={desk.voidTransfer}
      />

      {isAdmin && (<>
      {/* Update Delivery Fee & Status — hidden on print */}
      <OrderStatusPanel
        order={order}
        newStatus={newStatus}
        setNewStatus={setNewStatus}
        saving={saving}
        saved={saved}
        deliveryFeeInput={deliveryFeeInput}
        setDeliveryFeeInput={setDeliveryFeeInput}
        feeSaving={feeSaving}
        feeSaved={feeSaved}
        selectableStatuses={selectableStatuses}
        isTerminalStatus={isTerminalStatus}
        stockNoticeKey={stockNoticeKey}
        refused={refused}
        setRefused={setRefused}
        handleSaveFee={handleSaveFee}
        handleSaveStatus={handleSaveStatus}
      />

      {/* Admin Notes — hidden on print */}
      <OrderNotesPanel
        adminNotes={adminNotes}
        setAdminNotes={setAdminNotes}
        notesSaving={notesSaving}
        notesSaved={notesSaved}
        handleSaveNotes={handleSaveNotes}
      />

      {/* WhatsApp Notifications Log — hidden on print */}
      <OrderNotificationsPanel notif={notif} />
      </>)}
    </div>
  );
}
