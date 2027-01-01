import { useLocation } from "wouter";
import { useI18n } from "@/lib/i18n/context";
import { usePhoneLayout } from "@/lib/hooks/usePhoneLayout";
import { StickyActionBar } from "@/components/ui/sticky-action-bar";
import { dButtonVariants } from "@/components/ui/button";
import { LazyRowActions } from "@/components/admin/LazyRowActions";
import type { RowAction } from "@/components/admin/RowActionsSheet";

// The order's forward road; the next step is the first of these the status panel offers now.
const FORWARD = ["phone_verified", "preparing", "ready_for_dispatch", "shipped", "delivered"];

/** Scroll a panel of the order page into view, for the "⋯" lines that point at one. */
const goTo = (id: string) => document.getElementById(id)?.scrollIntoView?.({ behavior: "smooth", block: "start" });

/**
 * #943 A3: on a phone the order's next step is one sticky button at the bottom, with "⋯" beside it for the rest
 * (edit, delivery day, calls, transfers, print, return, cancel). The button picks the step in the status panel
 * and brings the panel up, so the fields a step needs (window, refused lines, cancel reason) are asked there,
 * in the one place the status changes.
 */
export function OrderPhoneBar({ orderId, next, label, canManage, canEdit, canReturn, onPick }: {
  orderId: string;
  /** What the status panel offers now (its own rules: pickup, preparing step, permissions). */
  next: string[];
  label: (status: string) => string;
  canManage: boolean;
  /** The edit panel shows for this order (orderEditShows). */
  canEdit: boolean;
  canReturn: boolean;
  onPick: (status: string) => void;
}) {
  const { t } = useI18n();
  const phone = usePhoneLayout();
  const [, navigate] = useLocation();
  if (!phone) return null;
  const forward = FORWARD.find((s) => next.includes(s));
  const steps: RowAction[] = [
    ...(canManage ? [
      ...(canEdit ? [{ label: t("Admin.OrderDesk.editTitle"), onSelect: () => goTo("order-edit") }] : []),
      { label: t("DeliveryTime.agreedWindowTitle"), onSelect: () => goTo("order-window") },
      { label: t("Admin.OrderDesk.callsTitle"), onSelect: () => goTo("order-calls") },
      { label: t("Admin.OrderDesk.transfersTitle"), onSelect: () => goTo("order-transfers") },
    ] : []),
    { label: t("Admin.OrderDetail.print"), onSelect: () => window.print() },
    ...(canReturn ? [{ label: t("Admin.Returns.returnAction"), onSelect: () => navigate(`/admin/returns/new?order=${orderId}`) }] : []),
    ...(next.includes("cancelled") ? [{ label: t("Admin.OrderDetail.cancelOrder"), onSelect: () => onPick("cancelled"), danger: true }] : []),
  ];
  if (!forward && steps.length === 0) return null;
  return (
    <StickyActionBar aria-label={t("Admin.OrderDetail.phoneBarLabel")} className="no-print flex items-center gap-2">
      {forward && (
        <button
          type="button"
          onClick={() => onPick(forward)}
          className={dButtonVariants({ size: "lg", className: "min-w-0 flex-1 justify-center" })}
        >
          {t("Admin.OrderDetail.nextStep").replace("{status}", label(forward))}
        </button>
      )}
      <LazyRowActions title={t("Admin.OrderDetail.phoneBarLabel")} actions={steps} className={forward ? undefined : "ml-auto"} />
    </StickyActionBar>
  );
}
