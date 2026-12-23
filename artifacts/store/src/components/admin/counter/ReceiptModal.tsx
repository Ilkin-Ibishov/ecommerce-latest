import { apiFetch } from "@/lib/api-client";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { CheckCircle2, Printer, PlusCircle } from "lucide-react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { ReceiptBody, type ReceiptSaleData } from "@/components/admin/counter/ReceiptBody";

import { dButtonVariants } from "@/components/ui/button";
interface ReceiptSale extends ReceiptSaleData {
  id: string;
}

export function ReceiptModal({
  saleId,
  tendered,
  change,
  onClose,
}: {
  saleId: string | null;
  tendered?: number | null;
  change?: number | null;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const [sale, setSale] = useState<ReceiptSale | null>(null);
  const [shop, setShop] = useState<{ name: string; phone: string }>({ name: "", phone: "" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!saleId) return;
    let cancelled = false;
    setSale(null);
    setError(false);
    setLoading(true);
    Promise.all([
      adminFetch(apiUrl(`/admin/counter/sales/${saleId}`)).then((r) => {
        if (!r.ok) throw new Error("Failed to fetch sale");
        return r.json();
      }),
      apiFetch("/site-settings").then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]).then(([s, settings]) => {
      if (cancelled) return;
      if (s && s.id === saleId) {
        setSale(s);
      } else {
        setError(true);
      }
      if (settings) {
        const name = typeof settings.store_name === "object"
          ? settings.store_name?.[locale] ?? Object.values(settings.store_name ?? {})[0]
          : settings.store_name;
        setShop({ name: String(name ?? ""), phone: String(settings.contact?.phone ?? "") });
      }
      setLoading(false);
    }).catch(() => {
      if (cancelled) return;
      setError(true);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [saleId, locale]);

  if (!saleId) return null;

  const isCurrentSale = sale && sale.id === saleId;

  return (
    <Dialog open={!!saleId} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3 text-xl font-semibold tracking-[-0.02em] text-ink">
            <span className="d-pop flex size-10 shrink-0 items-center justify-center rounded-full bg-success text-white motion-reduce:animate-none">
              <CheckCircle2 className="h-5 w-5" aria-hidden />
            </span>
            {t("Admin.Counter.saleCompletedTitle")}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {t("Admin.Counter.receiptDescription")}
          </DialogDescription>
        </DialogHeader>

        {error ? (
          <div className="space-y-4 py-6 text-center">
            <p className="text-sm text-destructive">{t("Admin.Counter.receiptError")}</p>
            <button
              type="button"
              onClick={onClose}
              className="d-press min-h-11 rounded-[10px] border border-input px-4 text-sm font-medium text-ink hover:bg-muted"
            >
              {t("Admin.Counter.close")}
            </button>
          </div>
        ) : loading || !isCurrentSale ? (
          <p className="py-8 text-center text-sm text-muted-foreground">{t("Admin.Counter.loadingReceipt")}</p>
        ) : (
          <div className="space-y-4">
            <style>
              {`@media print {
                body * { visibility: hidden !important; }
                #inpage-receipt, #inpage-receipt * { visibility: visible !important; }
                #inpage-receipt {
                  position: fixed !important;
                  left: 0 !important;
                  top: 0 !important;
                  width: 80mm !important;
                  background: white !important;
                  color: black !important;
                  padding: 8px !important;
                  margin: 0 !important;
                  box-shadow: none !important;
                  border: none !important;
                }
              }`}
            </style>

            {/* Visual Receipt Paper View */}
            <ReceiptBody
              id="inpage-receipt"
              className="mx-auto max-w-[80mm] rounded-[12px] bg-muted p-4 font-mono text-[12px] text-foreground print:bg-white print:text-black"
              sale={sale}
              shop={shop}
              locale={locale}
              tendered={tendered}
              change={change}
              labels={{
                defaultTitle: t("Admin.Counter.receiptDefaultTitle"),
                salePrefix: t("Admin.Counter.saleNumberPrefix"),
                voidedSuffix: t("Admin.Counter.voidedReceiptSuffix"),
                cashierLabel: t("Admin.Counter.cashierLabel"),
                inBox: t("Admin.GiftBoxes.inBox"),
                productFallback: t("Admin.Counter.productFallback"),
                discountLabel: t("Admin.Counter.discountLabel"),
                lineDiscountLabel: t("Admin.Counter.lineDiscount"),
                totalLabel: t("Admin.Counter.totalUpper"),
                depositLabel: t("Admin.Counter.receiptDepositLabel"),
                paidNowLabel: t("Admin.Counter.receiptPaidNowLabel"),
                paymentMethodLabel: t("Admin.Counter.paymentMethodReceiptLabel"),
          debtCustomerLabel: t("Admin.Counter.receiptDebtCustomer"),
                paymentMethods: {
                  cash: t("Admin.Counter.paymentCash"),
                  card: t("Admin.Counter.paymentCard"),
                  installment: t("Admin.Counter.paymentInstallment"),
                  other: t("Admin.Counter.paymentOther"),
                  card_to_card: t("Admin.Counter.paymentCardToCard"),
                  debt: t("Admin.Counter.paymentDebt"),
                  split: t("Admin.Counter.paymentSplit"),
                },
                markupLabel: t("Admin.Counter.installmentMarkupLabel"),
                monthsShort: t("Admin.Money.monthsShort"),
                internalNote: t("Admin.Counter.receiptInternalNote"),
                tenderedLabel: t("Admin.Counter.tenderedLabel"),
                changeLabel: t("Admin.Counter.changeLabel"),
                thankYou: t("Admin.Counter.thankYou"),
                currencyCode: "AZN",
                showLineCurrency: true,
              }}
            />

            {/* Action Buttons */}
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="d-press flex min-h-12 flex-1 items-center justify-center gap-2 rounded-[10px] border border-input bg-background font-medium text-ink hover:bg-muted"
              >
                <Printer className="h-4 w-4" />
                {t("Admin.Counter.printReceipt")}
              </button>
              <button
                type="button"
                onClick={onClose}
                className={dButtonVariants({ size: "touch", className: "gap-1.5" })}
              >
                <PlusCircle className="h-4 w-4" />
                {t("Admin.Counter.newSale")}
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
