import { Link, useLocation } from "wouter";
import { BookmarkCheck, ClipboardCheck, Plus, RotateCcw } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { formatAzn as formatMoney } from "@/lib/format-money";

import { dButtonVariants } from "@/components/ui/button";
import { LazyRowActions } from "@/components/admin/LazyRowActions";
import type { RowAction } from "@/components/admin/RowActionsSheet";
import { usePhoneLayout } from "@/lib/hooks/usePhoneLayout";
interface Props {
  /** #541: total value is cost (money.view). */
  seesValue: boolean;
  /** GET /admin/inventory/signals/reorder: stock.adjust. */
  canReorder: boolean;
  /** GET /admin/reservations: orders.view|counter.view. */
  canSeeHolds: boolean;
  /** POST /admin/reservations: orders.manage|counter.manage. */
  canHold: boolean;
  showTotals: boolean;
  productCount: number;
  totalValue: number;
  onNewDeposit: () => void;
}

/** Inventory title, a plain count/value line and the screen's actions (deposit is the main one). */
export function InventoryHeader({ seesValue, canReorder, canSeeHolds, canHold, showTotals, productCount, totalValue, onNewDeposit }: Props) {
  const { t } = useI18n();
  const phone = usePhoneLayout();
  const [, navigate] = useLocation();
  const subtitle = showTotals ? (
    <>
      {t("Admin.Products.productCount").replace("{count}", String(productCount))}
      {seesValue && (
        <>
          {" · "}
          {t("Admin.Inventory.totalValue")}{" "}
          <span className="font-semibold text-foreground tabular-nums">{formatMoney(totalValue)}</span>{" "}
          <span className="text-subtle">({t("Admin.StockUi.inventory.valueHint")})</span>
        </>
      )}
    </>
  ) : undefined;

  const phoneSteps: RowAction[] = [
    ...(canReorder ? [{ label: t("Admin.Inventory.viewReorder"), onSelect: () => navigate("/admin/inventory/reorder") }] : []),
    ...(canSeeHolds ? [{ label: t("Admin.Inventory.depositsHolds"), onSelect: () => navigate("/admin/reservations") }] : []),
    { label: t("Admin.Inventory.physicalStocktake"), onSelect: () => navigate("/admin/stocktakes") },
  ];

  return (
    <AdminPageHeader
      title={t("Admin.Inventory.title")}
      subtitle={subtitle}
      actions={phone ? (
        // #943 A2: one main button on a phone (new deposit); the other pages sit behind "⋯".
        <div className="flex items-center gap-1">
          {canHold && (
            <button type="button" onClick={onNewDeposit} className={dButtonVariants({ size: "sm" })}>
              <Plus aria-hidden="true" />
              {t("Admin.Inventory.newDeposit")}
            </button>
          )}
          <LazyRowActions title={t("Admin.Inventory.title")} actions={phoneSteps} />
        </div>
      ) : (
        <>
          {canReorder && (
            <Link href="/admin/inventory/reorder" className={dButtonVariants({ variant: "outline", size: "sm" })}>
              <RotateCcw aria-hidden="true" />
              {t("Admin.Inventory.viewReorder")}
            </Link>
          )}
          {canSeeHolds && (
            <Link href="/admin/reservations" className={dButtonVariants({ variant: "outline", size: "sm" })}>
              <BookmarkCheck aria-hidden="true" />
              {t("Admin.Inventory.depositsHolds")}
            </Link>
          )}
          <Link href="/admin/stocktakes" className={dButtonVariants({ variant: "outline", size: "sm" })}>
            <ClipboardCheck aria-hidden="true" />
            {t("Admin.Inventory.physicalStocktake")}
          </Link>
          {canHold && (
            <button type="button" onClick={onNewDeposit} className={dButtonVariants({ size: "sm" })}>
              <Plus aria-hidden="true" />
              {t("Admin.Inventory.newDeposit")}
            </button>
          )}
        </>
      )}
    />
  );
}
