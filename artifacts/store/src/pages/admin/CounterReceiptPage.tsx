import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { apiFetch } from "@/lib/api-client";
import { useEffect, useState } from "react";
import { Link, useParams } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { ReceiptBody, type ReceiptSaleData } from "@/components/admin/counter/ReceiptBody";
import { useI18n } from "@/lib/i18n/context";
import { Printer } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";

import { dButtonVariants } from "@/components/ui/button";
// A plain receipt (M3 spec §11): a view of the sale document, printed by the browser on narrow
// paper. No fiscal fields; if the accountant's written answer adds any, they go here only.
export default function CounterReceiptPage() {
  const { id } = useParams<{ id: string }>();
  const { t, locale } = useI18n();
  // #541: a return from this receipt (POST /admin/returns) needs orders.manage|counter.manage.
  const canReturn = useAdminRole().allows("orders.manage|counter.manage");
  const [sale, setSale] = useState<ReceiptSaleData | null>(null);
  const [shop, setShop] = useState<{ name: string; phone: string }>({ name: "", phone: "" });

  useEffect(() => {
    adminFetch(apiUrl(`/admin/counter/sales/${id}`)).then((r) => (r.ok ? r.json() : null)).then(setSale).catch(() => {});
    apiFetch("/site-settings").then((r) => (r.ok ? r.json() : null)).then((s) => {
      if (!s) return;
      const name = typeof s.store_name === "object" ? s.store_name?.az ?? Object.values(s.store_name ?? {})[0] : s.store_name;
      setShop({ name: String(name ?? ""), phone: String(s.contact?.phone ?? "") });
    }).catch(() => {});
  }, [id]);

  if (!sale) return <p role="status" className="p-6 text-sm text-muted-foreground">{t("Admin.Common.loading")}</p>;

  return (
    <div className="space-y-5 md:space-y-6">
    <AdminPageHeader
      className="print:hidden"
      back={{ href: "/admin/counter/sales", label: t("Admin.Counter.salesTitle") }}
      title={`${t("Admin.SellUi.receiptTitle")} #${sale.sale_number}`}
      actions={
        <>
          {sale.status === "posted" && canReturn && (
            <Link href={`/admin/returns/new?sale=${sale.sale_number}`} className={dButtonVariants({ variant: "outline" })}>
              {t("Admin.Returns.returnAction")}
            </Link>
          )}
          <button type="button" onClick={() => window.print()} className={dButtonVariants()}>
            <Printer className="size-4" aria-hidden="true" />
            {t("Admin.Counter.printReceipt")}
          </button>
        </>
      }
    />
    <div className="rounded-2xl bg-muted px-3 py-6 md:py-10 print:bg-transparent print:p-0">
    <div className="d-rise mx-auto max-w-[80mm] bg-white p-4 font-sans tabular text-[12px] leading-normal text-black shadow-[0_8px_20px_-12px_rgb(0_0_0/0.4)] print:p-0 print:shadow-none">
      <style>{"@media print { body * { visibility: hidden; } #receipt, #receipt * { visibility: visible; } #receipt { position: absolute; left: 0; top: 0; width: 80mm; } }"}</style>
      <ReceiptBody
        id="receipt"
        sale={sale}
        shop={shop}
        locale={locale}
        labels={{
          defaultTitle: "",
          salePrefix: t("Admin.Counter.saleNumberPrefix"),
          voidedSuffix: t("Admin.Counter.voidedReceiptSuffix"),
          cashierLabel: t("Admin.Counter.cashierLabel"),
          inBox: t("Admin.GiftBoxes.inBox"),
          productFallback: "",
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
            other: t("Admin.Counter.paymentOther"),
            card_to_card: t("Admin.Counter.paymentCardToCard"),
            debt: t("Admin.Counter.paymentDebt"),
            split: t("Admin.Counter.paymentSplit"),
          },
          thankYou: t("Admin.Counter.thankYou"),
          currencyCode: "AZN",
          showLineCurrency: false,
        }}
      />
    </div>
    </div>
    </div>
  );
}
