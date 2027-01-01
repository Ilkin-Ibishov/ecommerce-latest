import { useEffect, useState, useSyncExternalStore } from "react";
import { Link } from "wouter";
import { Printer } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { getAllowedNextStatuses } from "@/lib/order-status";
import { orderStockNoticeKey } from "./order-detail/stock-notice";
import { getStatusLabelFactory } from "./order-detail/status-label";
import { useOrderDetail } from "./order-detail/useOrderDetail";
import { useOrderNotifications } from "./order-detail/useOrderNotifications";
import { OrderSummaryCards } from "./order-detail/OrderSummaryCards";
import { OrderPhoneBar } from "./order-detail/OrderPhoneBar";
import { PhoneFold, revealAndScroll } from "./order-detail/PhoneFold";
import { OrderStatusPanel } from "./order-detail/OrderStatusPanel";
import { OrderNotesPanel } from "./order-detail/OrderNotesPanel";
import { OrderNotificationsPanel } from "./order-detail/OrderNotificationsPanel";
import { MANAGE_ORDER_STATUSES } from "./order-detail/constants";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { usePreparingStep } from "@/lib/hooks/usePreparingStep";
import { Notice } from "@/components/ui/notice";
import { cn } from "@/lib/utils";
import { formatDate, formatDateTime } from "@/lib/format-date";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { Badge } from "@/components/ui/badge";
import { OrderTimeline } from "@/components/admin/sell-ui/OrderTimeline";
import { OrderDetailSkeleton } from "@/components/admin/sell-ui/OrderDetailSkeleton";
import { orderStatusTone } from "@/lib/design/tones";
import { useOrderDesk } from "./order-detail/useOrderDesk";
import { OrderMarkNotices } from "./order-detail/OrderMarkNotices";
import { OrderCallsPanel } from "./order-detail/OrderCallsPanel";
import { OrderTransfersPanel } from "./order-detail/OrderTransfersPanel";
import { OrderEditPanel, orderEditShows } from "./order-detail/OrderEditPanel";
import { OrderCourierPanel } from "./order-detail/OrderCourierPanel";
import { OrderAddressPanel } from "./order-detail/OrderAddressPanel";
import { OrderDeliveryWindowPanel } from "./order-detail/OrderDeliveryWindowPanel";
import { isOrderLate } from "@/lib/order-due";
import { OrderAttemptsPanel } from "./order-detail/OrderAttemptsPanel";
import { OrderGiftPanel, useOrderRecipient } from "./order-detail/OrderGiftPanel";
import { useDeliveredByItem } from "./order-detail/refused-lines";

import { dButtonVariants } from "@/components/ui/button";
import { D_PANEL_MUTED } from "@/lib/design/d-classes";
import { orderNo } from "@workspace/common";
const RETURN_STATUSES = new Set(["delivered", "cancelled", "refused_at_delivery"]);
const DESKTOP_QUERY = "(min-width: 1024px)";
const subDesktop = (cb: () => void) => {
  const m = typeof window !== "undefined" ? window.matchMedia?.(DESKTOP_QUERY) : undefined;
  m?.addEventListener?.("change", cb);
  return () => m?.removeEventListener?.("change", cb);
};
const readDesktop = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(DESKTOP_QUERY).matches : true);
const useDesktopOrderLayout = () => useSyncExternalStore(subDesktop, readDesktop, () => true);

export default function OrderDetailPage({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const isDesktop = useDesktopOrderLayout();
  const {
    apiError, order, loading, loadError, loadOrder, newStatus, setNewStatus, saving, saved, error, setError,
    statusErrorMsg, setStatusErrorMsg, feeErrorMsg, setFeeErrorMsg, feeRequiredError, setFeeRequiredError,
    deliveryFeeInput, setDeliveryFeeInput, feeSaving, feeSaved, adminNotes, setAdminNotes, notesSaving, notesSaved,
    handleSaveStatus, handleAcceptOrder, handleSaveFee, handleSaveNotes, refused, setRefused, cancelReason, setCancelReason, cancellation,
    windowInput, setWindowInput,
  } = useOrderDetail(id);
  const getStatusLabel = getStatusLabelFactory(t, order?.is_pickup === true);
  // S9: sellers work the order desk; status, fee, notes and the message log stay the owner's.
  const { can, isOwner, loading: roleLoading } = useAdminRole();
  // #541: same keys as the order routes. Notes and the notification log stay the owner's (§4.4, BA-5).
  const manages = can("orders.manage");
  const seesSide = manages || can("orders.delivery_fee") || isOwner;
  const notif = useOrderNotifications({ id, saved, feeSaved, setError, apiError, enabled: isOwner && !roleLoading });
  const desk = useOrderDesk(id, () => void loadOrder(true));
  const delivered = useDeliveredByItem(id, order?.status);
  // #287: the gift part of the order, when it is one.
  const gift = useOrderRecipient(id);
  const linked = new URLSearchParams(window.location.search).get("linked") === "1";
  // Sellers move orders into preparing too, so they read the step from a route open to them.
  const preparingEnabled = usePreparingStep(!roleLoading);
  // #614: refresh the late warning once a minute while the page stays open.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  if (loading) return <OrderDetailSkeleton label={t("Admin.Common.loading")} />;
  if (loadError) return (
    <div className="space-y-4">
      <AdminPageHeader title={t("Admin.Orders.title")} back={{ href: "/admin/orders", label: t("Admin.OrderDetail.backToOrders") }} />
      <Notice
        tone="danger"
        action={
          <button type="button" onClick={() => void loadOrder()} className={dButtonVariants({ variant: "outline" })}>
            {t("Admin.Common.retry")}
          </button>
        }
      >
        {loadError}
      </Notice>
    </div>
  );
  if (!order) return (
    <div className="space-y-4">
      <AdminPageHeader title={t("Admin.OrderDetail.notFound")} back={{ href: "/admin/orders", label: t("Admin.OrderDetail.backToOrders") }} />
      <p className="text-muted-foreground">{t("Admin.SellUi.orderNotFoundHint")}</p>
    </div>
  );

  // #493: the order's kind and the store's preparing step shape the next statuses. A failed attempt is recorded with
  // its reason on its own screen (#496), so it is not offered here.
  const allowedNextStatuses = getAllowedNextStatuses(order.status, { isPickup: order.is_pickup === true, preparingEnabled })
    .filter((s) => s !== "delivery_failed")
    // #495: a Bolt, Wolt or post order goes on the way through the hand-over form in the delivery panel.
    .filter((s) => !(s === "shipped" && (order.delivery_kind === "external" || order.delivery_kind === "post")))
    // #496: a failed order goes out again or is cancelled with who caused it, in the attempts panel.
    .filter((s) => !(order.status === "delivery_failed" && (s === "ready_for_dispatch" || s === "cancelled")))
    // #541 (§4.3): without orders.cancel only the delivery steps are offered (PATCH …/status refuses the rest).
    .filter((s) => can("orders.cancel") || MANAGE_ORDER_STATUSES.includes(s));
  const selectableStatuses = [order.status, ...allowedNextStatuses];
  const isTerminalStatus = allowedNextStatuses.length === 0;
  const stockNoticeKey = orderStockNoticeKey(order, newStatus);

  const pickStatus = (s: string) => { setNewStatus(s); setStatusErrorMsg(""); setFeeRequiredError(false); };
  const statusPanel = (manages || can("orders.delivery_fee")) ? (
    <OrderStatusPanel
      order={order}
      canSetFee={can("orders.delivery_fee")}
      canSetStatus={manages}
      newStatus={newStatus}
      setNewStatus={pickStatus}
      saving={saving}
      saved={saved}
      deliveryFeeInput={deliveryFeeInput}
      setDeliveryFeeInput={(v) => { setDeliveryFeeInput(v); setFeeErrorMsg(""); setFeeRequiredError(false); }}
      feeSaving={feeSaving}
      feeSaved={feeSaved}
      selectableStatuses={selectableStatuses}
      isTerminalStatus={isTerminalStatus}
      stockNoticeKey={stockNoticeKey}
      refused={refused}
      setRefused={setRefused}
      cancelReason={cancelReason}
      setCancelReason={setCancelReason}
      windowInput={windowInput}
      setWindowInput={setWindowInput}
      statusError={statusErrorMsg}
      feeError={feeErrorMsg}
      feeRequiredError={feeRequiredError}
      handleSaveFee={handleSaveFee}
      handleSaveStatus={handleSaveStatus}
      onAcceptOrder={handleAcceptOrder}
    />
  ) : null;

  return (
    <div className="space-y-5 md:space-y-6">
      <AdminPageHeader
        back={{ href: "/admin/orders", label: t("Admin.OrderDetail.backToOrders"), className: "no-print" }}
        title={t("Admin.OrderDetail.orderTitle").replace("{id}", orderNo(order))}
        badge={<Badge variant={orderStatusTone(order.status)} className="text-[13px]">{getStatusLabel(order.status)}</Badge>}
        subtitle={<span className="tabular">{formatDateTime(order.created_at)} · {order.customer_name}</span>}
        actions={
          <div className="flex flex-wrap gap-2 no-print max-md:hidden">
            <button type="button" onClick={() => window.print()} className={dButtonVariants({ variant: "outline" })}>
              <Printer size={15} aria-hidden="true" /> {t("Admin.OrderDetail.print")}
            </button>
            {/* S11: a delivered order takes a return; a cancelled or refused one can send a transfer back. */}
            {RETURN_STATUSES.has(order.status) && (
              <Link href={`/admin/returns/new?order=${order.id}`} className={dButtonVariants({ variant: "outline" })}>
                {t("Admin.Returns.returnAction")}
              </Link>
            )}
          </div>
        }
      />

      {/* Print-only store header */}
      <div className="hidden print:block border-b pb-4 mb-4">
        <p className="text-lg font-bold">{t("Admin.OrderDetail.deliveryReceipt")}</p>
        <p className="text-sm text-gray-500">{formatDate(order.created_at)}</p>
      </div>

      <section aria-label={t("Admin.SellUi.orderRoad")} className={cn(D_PANEL_MUTED, "no-print")}>
        <OrderTimeline status={order.status} label={getStatusLabel} ariaLabel={t("Admin.SellUi.orderRoad")} isPickup={order.is_pickup === true} />
      </section>

      {error && <Notice tone="danger" className="no-print">{error}</Notice>}
      {/* #497: why and who for a cancelled order. */}
      {order.status === "cancelled" && cancellation && (
        <Notice tone="info">
          {t("Admin.OrderDetail.cancelledWhy")
            .replace("{reason}", cancellation.reason ?? t("Admin.OrderDetail.cancelNoReason"))
            .replace("{who}", t(`Admin.OrderDetail.cancelledBy_${cancellation.cancelled_by_role}`))}
        </Notice>
      )}

      {linked && <Notice tone="info" className="no-print">{t("Admin.OrderDesk.customerLinked")}</Notice>}
      {isOrderLate(order, now) && (
        <Notice tone="danger" role="status" className="no-print">
          {t(order.is_pickup ? "DeliveryTime.latePickupNotice" : "DeliveryTime.lateNotice")}
        </Notice>
      )}
      <OrderMarkNotices mark={desk.mark} total={Number(order.total_azn)} />
      {desk.loadError && <Notice tone="danger" className="no-print">{desk.loadError}</Notice>}

      <div className={cn("grid items-start gap-5 md:gap-6", seesSide && "lg:grid-cols-[minmax(0,1fr)_minmax(320px,380px)]")}>
        <div className="min-w-0 space-y-5 md:space-y-6">
          <OrderSummaryCards order={order} delivered={delivered} />
          {/* #708: on phones, put status / delivery fee right after the summary instead of below every panel. */}
          {!isDesktop && statusPanel && <div id="order-status-panel" className="scroll-mt-20">{statusPanel}</div>}
          {gift && <OrderGiftPanel orderId={order.id} gift={gift} status={order.status} toCollect={Number(desk.mark?.to_collect ?? 0)} />}

          {manages && <OrderCourierPanel order={order} onChanged={() => void loadOrder(true)} />}
          <OrderDeliveryWindowPanel order={order} canEdit={manages} onSaved={() => void loadOrder(true)} />
          <OrderAttemptsPanel order={order} onChanged={() => void loadOrder(true)} />
          {manages && <OrderEditPanel order={order} isOwner={isOwner} onSaved={() => { void loadOrder(true); void desk.reload(); }} />}
          <OrderAddressPanel order={order} canChangeAddress={manages} changesAfterDispatch={can("orders.cancel")} onSaved={() => void loadOrder(true)} />
          <PhoneFold title={t("Admin.OrderDesk.callsTitle")} count={desk.calls.length}>
            <OrderCallsPanel status={order.status} calls={desk.calls} canLog={manages} logCall={desk.logCall} />
          </PhoneFold>
          <PhoneFold title={t("Admin.OrderDesk.transfersTitle")} count={desk.transfers.filter((tr) => !tr.voided_at).length}>
            <OrderTransfersPanel
              status={order.status}
              transfers={desk.transfers}
              canRecord={manages}
              canVoid={can("money.out")}
              recordTransfer={desk.recordTransfer}
              voidTransfer={desk.voidTransfer}
            />
          </PhoneFold>
        </div>

        {seesSide && (
        <aside className="min-w-0 space-y-5 md:space-y-6 lg:sticky lg:top-6">
          {/* Update Delivery Fee & Status — hidden on print */}
          {isDesktop && statusPanel}

          {/* Admin Notes — hidden on print */}
          {isOwner && (
            <PhoneFold title={t("Admin.OrderDetail.sectionAdminNotes")} count={adminNotes.trim() ? 1 : 0}>
              <OrderNotesPanel
                adminNotes={adminNotes}
                setAdminNotes={setAdminNotes}
                notesSaving={notesSaving}
                notesSaved={notesSaved}
                handleSaveNotes={handleSaveNotes}
              />
            </PhoneFold>
          )}

          {/* WhatsApp Notifications Log — hidden on print */}
          {isOwner && <OrderNotificationsPanel notif={notif} />}
        </aside>
        )}
      </div>
      <OrderPhoneBar
        orderId={order.id}
        next={manages ? allowedNextStatuses : []}
        label={getStatusLabel}
        canManage={manages}
        canEdit={manages && orderEditShows(order, isOwner)}
        canReturn={RETURN_STATUSES.has(order.status)}
        onPick={(s) => {
          pickStatus(s);
          revealAndScroll("order-status-panel");
        }}
      />
    </div>
  );
}
