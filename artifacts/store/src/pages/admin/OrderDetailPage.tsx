import { Link } from "wouter";
import { Printer } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { getAllowedNextStatuses, RESTOCK_STATUSES } from "@/lib/order-status";
import { STATUS_COLORS } from "./order-detail/constants";
import { getStatusLabelFactory } from "./order-detail/status-label";
import { useOrderDetail } from "./order-detail/useOrderDetail";
import { useOrderNotifications } from "./order-detail/useOrderNotifications";
import { OrderSummaryCards } from "./order-detail/OrderSummaryCards";
import { OrderStatusPanel } from "./order-detail/OrderStatusPanel";
import { OrderNotesPanel } from "./order-detail/OrderNotesPanel";
import { OrderNotificationsPanel } from "./order-detail/OrderNotificationsPanel";

export default function OrderDetailPage({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const getStatusLabel = getStatusLabelFactory(t);
  const {
    apiError, order, loading, loadError, loadOrder, newStatus, setNewStatus, saving, saved, error, setError,
    deliveryFeeInput, setDeliveryFeeInput, feeSaving, feeSaved, adminNotes, setAdminNotes, notesSaving, notesSaved,
    handleSaveStatus, handleSaveFee, handleSaveNotes,
  } = useOrderDetail(id);
  const notif = useOrderNotifications({ id, saved, feeSaved, setError, apiError });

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
  const willRestockOnSave =
    newStatus !== order.status &&
    (RESTOCK_STATUSES as readonly string[]).includes(newStatus);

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
      </div>

      {/* Print-only store header */}
      <div className="hidden print:block border-b pb-4 mb-4">
        <p className="text-lg font-bold">{t("Admin.OrderDetail.deliveryReceipt")}</p>
        <p className="text-sm text-gray-500">{new Date(order.created_at).toLocaleDateString(locale, { year: "numeric", month: "long", day: "numeric" })}</p>
      </div>

      {error && <div role="alert" className="bg-destructive/10 text-destructive text-sm px-4 py-3 rounded-lg no-print">{error}</div>}

      <OrderSummaryCards order={order} />

      {/* Items */}
      <div className="bg-card border border-border rounded-xl p-5 space-y-3">
        <h2 className="font-semibold text-sm">{t("Admin.OrderDetail.sectionItems")}</h2>
        <div className="divide-y divide-border">
          {(order.order_items ?? []).map((item: any) => (
            <div key={item.id} className="flex justify-between py-2 text-sm">
              <span className="text-muted-foreground">
                {item.product_title_snapshot ?? item.products?.product_translations?.[0]?.title ?? t("Admin.Counter.productFallback")} ×{item.quantity}
              </span>
              <span className="font-medium">{Number(item.line_total).toFixed(2)} AZN</span>
            </div>
          ))}
        </div>
      </div>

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
        willRestockOnSave={willRestockOnSave}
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
    </div>
  );
}
