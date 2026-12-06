import { useEffect, useState } from "react";
import { useParams } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { ReceiptBody, type ReceiptSaleData } from "@/components/admin/counter/ReceiptBody";

const PAYMENT: Record<string, string> = { cash: "Nağd", card: "Kart", other: "Digər" };

// A plain receipt (M3 spec §11): a view of the sale document, printed by the browser on narrow
// paper. No fiscal fields; if the accountant's written answer adds any, they go here only.
export default function CounterReceiptPage() {
  const { id } = useParams<{ id: string }>();
  const [sale, setSale] = useState<ReceiptSaleData | null>(null);
  const [shop, setShop] = useState<{ name: string; phone: string }>({ name: "", phone: "" });

  useEffect(() => {
    adminFetch(apiUrl(`/admin/counter/sales/${id}`)).then((r) => (r.ok ? r.json() : null)).then(setSale).catch(() => {});
    fetch(apiUrl("/site-settings")).then((r) => (r.ok ? r.json() : null)).then((s) => {
      if (!s) return;
      const name = typeof s.store_name === "object" ? s.store_name?.az ?? Object.values(s.store_name ?? {})[0] : s.store_name;
      setShop({ name: String(name ?? ""), phone: String(s.contact?.phone ?? "") });
    }).catch(() => {});
  }, [id]);

  if (!sale) return <p className="p-6 text-muted-foreground">Yüklənir…</p>;

  return (
    <div className="mx-auto max-w-[80mm] bg-white p-4 font-mono text-[12px] text-black print:p-0">
      <style>{"@media print { body * { visibility: hidden; } #receipt, #receipt * { visibility: visible; } #receipt { position: absolute; left: 0; top: 0; width: 80mm; } }"}</style>
      <ReceiptBody
        id="receipt"
        sale={sale}
        shop={shop}
        locale="az-AZ"
        labels={{
          defaultTitle: "",
          salePrefix: "Satış",
          voidedSuffix: " (LƏĞV EDİLİB)",
          cashierLabel: "Kassir:",
          productFallback: "",
          discountLabel: "Endirim",
          totalLabel: "CƏMİ",
          paymentMethodLabel: "Ödəniş:",
          paymentMethods: PAYMENT,
          thankYou: "Təşəkkür edirik!",
          currencyCode: "AZN",
          showLineCurrency: false,
        }}
      />
      <button type="button" onClick={() => window.print()} className="mt-4 w-full rounded bg-black py-2 font-sans text-white print:hidden">Çap et</button>
    </div>
  );
}
