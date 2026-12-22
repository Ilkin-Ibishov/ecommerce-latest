import { useState, useEffect } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch, adminJson } from "@/lib/admin-fetch";
import { toast } from "@/hooks/use-toast";
import { useI18n } from "@/lib/i18n/context";
import { AlertTriangle, Clock, RefreshCw } from "lucide-react";

interface AgedReservation {
  id: string;
  reservation_number: string;
  customer_name: string;
  customer_phone: string;
  agreed_price: number;
  paid_amount: number;
  quantity: number;
  status: string;
  effective_status: string;
  created_at: string;
  days_old?: number;
  variant_sku?: string | null;
  product_title?: string | null;
}

// #541: GET /admin/reservations/aged and POST …/release need refunds.approve.
export function AgedReservationsList({ canRelease }: { canRelease: boolean }) {
  const { t } = useI18n();
  const [items, setItems] = useState<AgedReservation[]>([]);
  const [loading, setLoading] = useState(true);
  const [daysThreshold, setDaysThreshold] = useState("30");
  const [releaseId, setReleaseId] = useState<string | null>(null);
  const [releaseReason, setReleaseReason] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchAged = () => {
    setLoading(true);
    setError(null);
    adminFetch(apiUrl(`/admin/reservations/aged?days=${daysThreshold}`))
      .then(async (r) => {
        if (!r.ok) {
          const j = await r.json().catch(() => ({}));
          throw new Error(j.error || `${t("Admin.Reservations.agedLoadFailed")} (${r.status})`);
        }
        return r.json();
      })
      .then((data) => {
        const list = Array.isArray(data) ? data : (data?.items ?? []);
        setItems(list);
        setLoading(false);
      })
      .catch((err) => { setError(err.message); setLoading(false); });
  };

  useEffect(() => {
    fetchAged();
  }, [daysThreshold]);

  const handleRelease = async (id: string) => {
    if (!releaseReason.trim()) {
      const msg = t("Admin.Reservations.releaseReasonRequired");
      setError(msg);
      toast({ title: t("Admin.Common.error"), description: msg, variant: "destructive" });
      return;
    }
    setActionLoading(true);
    setError(null);
    try {
      await adminJson<{ success?: boolean }>(apiUrl(`/admin/reservations/${id}/release`), {
        method: "POST",
        body: JSON.stringify({ release_reason: releaseReason.trim() }),
      });
      setReleaseId(null);
      setReleaseReason("");
      fetchAged();
    } catch (e: unknown) {
      const msg = e instanceof Error && e.message ? e.message : t("Admin.Reservations.releaseFailed");
      setError(msg);
      toast({ title: t("Admin.Common.error"), description: msg, variant: "destructive" });
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <Clock size={16} className="text-amber-500" />
          <h2 className="text-sm font-semibold">{t("Admin.Reservations.agedTitle")}</h2>
          <span className="text-xs text-muted-foreground">{t("Admin.Reservations.agedCount").replace("{count}", String(items.length))}</span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span>{t("Admin.Reservations.threshold")}</span>
          <select
            aria-label={t("Admin.Reservations.ageAria")}
            value={daysThreshold}
            onChange={(e) => setDaysThreshold(e.target.value)}
            className="px-2 py-1 rounded border border-border bg-background"
          >
            <option value="7">{t("Admin.Reservations.days7")}</option>
            <option value="14">{t("Admin.Reservations.days14")}</option>
            <option value="30">{t("Admin.Reservations.days30")}</option>
            <option value="60">{t("Admin.Reservations.days60")}</option>
          </select>
          <button type="button" onClick={fetchAged} aria-label={t("Admin.Reservations.refreshAria")} className="p-3 -m-2 rounded hover:bg-muted text-muted-foreground">
            <RefreshCw size={13} aria-hidden="true" className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {error && <div role="alert" className="p-3 text-xs rounded bg-destructive/10 text-destructive">{error}</div>}

      <div className="border border-border rounded-xl bg-card overflow-x-auto">
        <table className="admin-cards w-full text-xs">
          <thead>
            <tr className="border-b border-border bg-muted/40 text-muted-foreground text-left">
              <th className="px-3 py-2">{t("Admin.Reservations.colHold")}</th>
              <th className="px-3 py-2">{t("Admin.Reservations.colCustomer")}</th>
              <th className="px-3 py-2">{t("Admin.Reservations.colItem")}</th>
              <th className="px-3 py-2 text-right">{t("Admin.Reservations.colAgreed")}</th>
              <th className="px-3 py-2 text-right">{t("Admin.Reservations.colPaid")}</th>
              <th className="px-3 py-2 text-center">{t("Admin.Reservations.colEffective")}</th>
              <th className="px-3 py-2 text-center">{t("Admin.Reservations.colAge")}</th>
              {canRelease && <th className="px-3 py-2 text-right">{t("Admin.Reservations.colAction")}</th>}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={8} className="p-4 text-center text-muted-foreground">{t("Admin.Reservations.agedLoading")}</td></tr>
            ) : items.length === 0 ? (
              <tr><td colSpan={8} className="p-4 text-center text-muted-foreground">{t("Admin.Reservations.agedNone").replace("{days}", daysThreshold)}</td></tr>
            ) : items.map((r) => {
              const days = r.days_old ?? Math.floor((Date.now() - new Date(r.created_at).getTime()) / (1000 * 60 * 60 * 24));
              return (
                <tr key={r.id} className="border-b border-border/50 hover:bg-muted/20">
                  <td data-label={t("Admin.Reservations.colHold")} className="px-3 py-2 font-mono font-medium">{r.reservation_number}</td>
                  <td data-label={t("Admin.Reservations.colCustomer")} className="px-3 py-2">
                    <div>
                      <p className="font-semibold">{r.customer_name}</p>
                      <a href={`tel:${r.customer_phone}`} className="text-muted-foreground hover:underline">{r.customer_phone}</a>
                    </div>
                  </td>
                  <td data-label={t("Admin.Reservations.colItem")} className="px-3 py-2">
                    <div>
                      <p className="line-clamp-2 md:line-clamp-1">{r.product_title ?? r.variant_sku ?? t("Admin.Reservations.variantFallback")}</p>
                      <span className="text-[10px] text-muted-foreground font-mono">{t("Admin.Reservations.units").replace("{count}", String(r.quantity))}</span>
                    </div>
                  </td>
                  <td data-label={t("Admin.Reservations.colAgreed")} className="px-3 py-2 text-right font-medium">{Number(r.agreed_price).toFixed(2)} AZN</td>
                  <td data-label={t("Admin.Reservations.colPaid")} className="px-3 py-2 text-right text-green-600 font-medium">{Number(r.paid_amount).toFixed(2)} AZN</td>
                  <td data-label={t("Admin.Reservations.colEffective")} className="px-3 py-2 text-center">
                    <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                      r.effective_status === "expired" ? "bg-red-500/10 text-red-600" : "bg-amber-500/10 text-amber-600"
                    }`}>
                      {["active", "fulfilled", "expired", "released"].includes(r.effective_status) ? t(`Admin.Reservations.status_${r.effective_status}`) : r.effective_status}
                    </span>
                  </td>
                  <td data-label={t("Admin.Reservations.colAge")} className="px-3 py-2 text-center">
                    <span className="font-bold text-amber-600">{t("Admin.Reservations.daysShort").replace("{count}", String(days))}</span>
                  </td>
                  {canRelease && (
                    <td className="px-3 py-2 text-right">
                      {releaseId === r.id ? (
                        <div className="flex flex-col gap-1 items-end">
                          <input
                            type="text"
                            aria-label={t("Admin.Reservations.releaseReasonAria")}
                            placeholder={t("Admin.Reservations.releaseReasonPlaceholder")}
                            value={releaseReason}
                            onChange={(e) => setReleaseReason(e.target.value)}
                            className="px-2 py-0.5 rounded border border-border bg-background w-36 max-md:min-h-10 max-md:w-full max-md:text-base"
                          />
                          <div className="flex gap-1">
                            <button
                              onClick={() => handleRelease(r.id)}
                              disabled={actionLoading}
                              className="px-2 py-0.5 rounded bg-destructive text-destructive-foreground font-semibold"
                            >
                              {t("Admin.Common.confirm")}
                            </button>
                            <button
                              onClick={() => { setReleaseId(null); setReleaseReason(""); }}
                              className="px-2 py-0.5 rounded border border-border text-muted-foreground"
                            >
                              {t("Admin.Common.cancel")}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          onClick={() => setReleaseId(r.id)}
                          className="px-2 py-1 rounded border border-destructive/30 hover:bg-destructive/10 text-destructive text-[11px] font-semibold"
                        >
                          {t("Admin.Reservations.release")}
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
