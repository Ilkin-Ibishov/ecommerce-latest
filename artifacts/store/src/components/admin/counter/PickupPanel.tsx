import { useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch, adminJson, AdminApiError } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";

interface Reservation {
  id: string;
  reservation_number: string;
  customer_name: string;
  customer_phone: string;
  agreed_price: number;
  paid_amount: number;
  quantity: number;
  product_title?: string | null;
}

// Refused pick-ups the seller can act on; anything else gets the general message.
const PICKUP_ERRORS: Record<string, "Admin.Counter.pickupShortfall" | "Admin.Counter.pickupNotActive" | "Admin.Counter.pickupOrderHold"> = {
  ST015: "Admin.Counter.pickupShortfall",
  ST017: "Admin.Counter.pickupNotActive",
  ST080: "Admin.Counter.pickupOrderHold",
};

// Deposit pick-up at the till: fulfil_reservation writes a till sale at the agreed price, paid by
// the deposit plus the balance in the chosen method (S4 AC 16, rules 05-counter.md). The method
// choice shows only once holds are found, so the till keeps one Cash/Card choice on screen.
export function PickupPanel() {
  const { t } = useI18n();
  const [method, setMethod] = useState<"cash" | "card">("cash");
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Reservation[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  const search = async () => {
    setMessage(null);
    const res = await adminFetch(apiUrl(`/admin/reservations?status=active&search=${encodeURIComponent(query.trim())}`));
    if (!res.ok) {
      setFound([]);
      return;
    }
    const body = await res.json().catch(() => null);
    setFound(Array.isArray(body) ? body : (body?.items ?? []));
  };

  const fulfil = async (r: Reservation) => {
    const balance = Math.max(0, Number(r.agreed_price) - Number(r.paid_amount));
    if (!confirm(t("Admin.Counter.pickupConfirm").replace("{name}", r.customer_name).replace("{amount}", balance.toFixed(2)))) return;
    try {
      await adminJson<Reservation>(apiUrl(`/admin/reservations/${r.id}/fulfil`), {
        method: "POST",
        body: JSON.stringify({ final_payment: balance, payment_method: method }),
      });
      setMessage(t("Admin.Counter.pickupDone").replace("{number}", r.reservation_number));
      setFound((list) => list.filter((x) => x.id !== r.id));
    } catch (e) {
      const key = e instanceof AdminApiError && e.code ? PICKUP_ERRORS[e.code] : undefined;
      setMessage(t(key ?? "Admin.Counter.pickupFailed"));
    }
  };

  return (
    <section aria-labelledby="pickup-title" className="rounded-2xl border border-border bg-card p-4 md:p-5">
      <h2 id="pickup-title" className="mb-3 text-base font-semibold tracking-[-0.01em] text-ink">{t("Admin.Counter.pickupTitle")}</h2>
      <div className="flex gap-2">
        <input value={query} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void search(); }}
          placeholder={t("Admin.Counter.pickupPlaceholder")} aria-label={t("Admin.Counter.pickupPlaceholder")}
          className="h-11 min-w-0 flex-1 rounded-[10px] border border-input bg-background px-3 text-base text-ink focus:outline-none focus:ring-2 focus:ring-ring md:h-10 md:text-sm" />
        <button type="button" onClick={() => void search()} disabled={!query.trim()}
          className="d-press min-h-11 rounded-[10px] border border-input bg-background px-4 text-sm font-medium text-ink hover:bg-muted disabled:opacity-50 md:min-h-10">{t("Admin.Counter.pickupSearch")}</button>
      </div>
      {found.length > 0 && (
      <fieldset className="mt-2 flex flex-wrap items-center gap-3 text-sm">
        <legend className="mb-1 font-medium">{t("Admin.Counter.pickupMethod")}</legend>
        {(["cash", "card"] as const).map((m) => (
          <span key={m} className="inline-flex min-h-11 items-center gap-2">
            <input type="radio" id={`pickup-method-${m}`} name="pickup_method" value={m} checked={method === m}
              onChange={() => setMethod(m)} className="size-4 accent-primary" />
            <label htmlFor={`pickup-method-${m}`}>{m === "cash" ? t("Admin.Counter.paymentCash") : t("Admin.Counter.paymentCard")}</label>
          </span>
        ))}
      </fieldset>
      )}
      {message && <p role="status" className="mt-2 text-sm">{message}</p>}
      <ul className="mt-2 space-y-2">
        {found.map((r) => (
          <li key={r.id} className="d-rise flex flex-wrap items-center justify-between gap-3 rounded-[12px] bg-muted p-3 text-sm">
            <span>
              <strong>{r.reservation_number}</strong> · {r.customer_name} · {r.product_title ?? ""} × {r.quantity}
              <br />{t("Admin.Counter.pickupBalance").replace("{amount}", Math.max(0, Number(r.agreed_price) - Number(r.paid_amount)).toFixed(2))}
            </span>
            <button type="button" onClick={() => void fulfil(r)}
              className="d-press min-h-11 rounded-[10px] bg-primary px-4 font-semibold text-primary-foreground hover:bg-primary/90 md:min-h-10">{t("Admin.Counter.pickupHandOver")}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
