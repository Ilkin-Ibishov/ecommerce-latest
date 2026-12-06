import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminFetch, adminJson } from "@/lib/admin-fetch";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "@/lib/i18n/context";
import { TableEmptyState } from "@/components/admin/TableEmptyState";

interface Sale {
  id: string;
  sale_number: number;
  posting_date: string;
  payment_method: string;
  total_amount: number;
  status: "posted" | "needs_owner" | "voided";
  needs_owner_reason: string | null;
  total_mismatch?: boolean;
  cashier?: { full_name: string | null } | null;
}
interface FlaggedLine {
  sale_id: string; line_no: number; quantity: number; list_unit_price: number; charged_unit_price: number;
  price_mismatch: boolean; reservation_override: boolean; posted_after_count: boolean;
  counter_sales: { sale_number: number; posting_date: string; status: string } | null;
}

export default function CounterSalesPage() {
  const { t, locale } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;
  const [tab, setTab] = useState<"all" | "flagged">("all");
  const [sales, setSales] = useState<Sale[]>([]);
  const [flagged, setFlagged] = useState<{ lines: FlaggedLine[]; sales: Sale[] }>({ lines: [], sales: [] });
  const [isOwner, setIsOwner] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  // Accessible void confirmation dialog state
  const [voidTarget, setVoidTarget] = useState<Sale | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidError, setVoidError] = useState<string | null>(null);
  const voidDialogRef = useRef<HTMLDialogElement>(null);
  const voidTitleId = useId();
  const voidReasonId = useId();

  const getStatusText = (status: Sale["status"]) => {
    switch (status) {
      case "posted": return t("Admin.Counter.statusPosted");
      case "needs_owner": return t("Admin.Counter.statusNeedsOwner");
      case "voided": return t("Admin.Counter.statusVoided");
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const salesRes = await adminFetch(apiUrl("/admin/counter/sales"));
      if (!salesRes.ok) {
        const j: { error?: string } = await salesRes.json().catch(() => ({}));
        throw new Error(j.error ?? tRef.current("Admin.Common.error"));
      }
      const salesData = (await salesRes.json()) as Sale[];
      setSales(Array.isArray(salesData) ? salesData : []);

      if (isOwner) {
        const flaggedRes = await adminFetch(apiUrl("/admin/counter/flagged"));
        if (!flaggedRes.ok) {
          const j: { error?: string } = await flaggedRes.json().catch(() => ({}));
          throw new Error(j.error ?? tRef.current("Admin.Common.error"));
        }
        const flaggedData = (await flaggedRes.json()) as { lines?: FlaggedLine[]; sales?: Sale[] };
        setFlagged({
          lines: Array.isArray(flaggedData.lines) ? flaggedData.lines : [],
          sales: Array.isArray(flaggedData.sales) ? flaggedData.sales : [],
        });
      }
    } catch (e) {
      setLoadError(e instanceof Error && e.message ? e.message : tRef.current("Admin.Common.networkError"));
    } finally {
      setLoading(false);
    }
  }, [isOwner]);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) return;
      const { data } = await supabase.from("users").select("role").eq("id", user.id).single();
      setIsOwner(data?.role === "admin");
    }).catch(() => {});
  }, []);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const dialog = voidDialogRef.current;
    if (!dialog) return;
    if (voidTarget) {
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") {
          dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
      }
    } else if (dialog.open) {
      if (typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
    }
  }, [voidTarget]);

  const act = async (saleId: string, path: string, body?: object, onError: (msg: string) => void = setMessage): Promise<boolean> => {
    if (pendingId) return false;
    setPendingId(saleId);
    setMessage(null);
    try {
      await adminJson<Sale>(apiUrl(path), { method: "POST", body: JSON.stringify(body ?? {}) });
      await load();
      return true;
    } catch (e) {
      const msg = e instanceof Error && e.message ? e.message : t("Admin.Common.error");
      onError(msg);
      return false;
    } finally {
      setPendingId(null);
    }
  };

  const openVoidDialog = (s: Sale) => {
    if (pendingId) return;
    setVoidTarget(s);
    setVoidReason("");
    setVoidError(null);
  };

  const closeVoidDialog = () => {
    if (pendingId) return;
    setVoidTarget(null);
    setVoidReason("");
    setVoidError(null);
  };

  const handleConfirmVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTarget || pendingId) return;
    const trimmed = voidReason.trim();
    if (!trimmed) {
      setVoidError(t("Admin.Counter.voidPrompt").replace("{saleNumber}", String(voidTarget.sale_number)));
      return;
    }
    setVoidError(null);
    const ok = await act(voidTarget.id, `/admin/counter/sales/${voidTarget.id}/void`, { reason: trimmed }, setVoidError);
    if (ok) {
      setVoidTarget(null);
      setVoidReason("");
    }
  };

  const row = (s: Sale) => (
    <tr key={s.id} className="border-b border-border hover:bg-muted/40 transition-colors">
      <td className="px-3 py-2.5"><Link href={`/admin/counter/receipt/${s.id}`} className="font-medium underline">#{s.sale_number}</Link></td>
      <td className="px-3 py-2.5 text-muted-foreground">{new Date(s.posting_date).toLocaleString(locale)}</td>
      <td className="px-3 py-2.5">{s.cashier?.full_name ?? "—"}</td>
      <td className="px-4 py-2.5 text-right font-medium tabular-nums">{Number(s.total_amount).toFixed(2)} AZN</td>
      <td className="px-4 py-2.5">{getStatusText(s.status)}{s.total_mismatch && ` · ${t("Admin.Counter.amountMismatch")}`}</td>
      {isOwner && (
        <td className="px-3 py-2.5 space-x-2 text-right">
          {s.status === "needs_owner" && (
            <button
              type="button"
              disabled={pendingId !== null}
              onClick={() => void act(s.id, `/admin/counter/sales/${s.id}/post-pending`)}
              className="text-primary underline disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {t("Admin.Counter.postPendingStock")}
            </button>
          )}
          {s.status !== "voided" && (
            <button
              type="button"
              disabled={pendingId !== null}
              onClick={() => openVoidDialog(s)}
              className="text-destructive underline disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {t("Admin.Counter.voidSale")}
            </button>
          )}
        </td>
      )}
    </tr>
  );

  const visibleRows = tab === "all" ? sales : flagged.sales;
  const colSpan = isOwner ? 6 : 5;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("Admin.Counter.salesTitle")}</h1>
        <Link href="/admin/counter" className="text-sm text-primary underline">{t("Admin.Counter.backToCounter")}</Link>
      </div>
      {isOwner && (
        <div className="flex gap-2" role="tablist">
          {(["all", "flagged"] as const).map((tTab) => (
            <button key={tTab} type="button" role="tab" aria-selected={tab === tTab} onClick={() => setTab(tTab)}
              className={`rounded-lg px-3 py-1.5 text-sm ${tab === tTab ? "bg-primary text-primary-foreground" : "bg-muted"}`}>
              {tTab === "all" ? t("Admin.Counter.tabAll") : t("Admin.Counter.tabFlagged").replace("{count}", String(flagged.sales.length + flagged.lines.length))}
            </button>
          ))}
        </div>
      )}
      {message && <p role="alert" className="text-sm text-destructive">{message}</p>}
      {loadError && visibleRows.length > 0 && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-lg bg-destructive/10 px-4 py-2.5 text-sm text-destructive">
          <span>{loadError}</span>
          <button type="button" onClick={() => void load()} className="rounded border border-border bg-background px-3 py-1 text-xs font-medium text-foreground hover:bg-muted transition">
            {t("Admin.Common.retry")}
          </button>
        </div>
      )}
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm" aria-busy={loading}>
          <thead className="border-b border-border bg-muted/30 text-left text-muted-foreground">
            <tr>
              <th className="px-3 py-2.5 font-medium">№</th>
              <th className="px-3 py-2.5 font-medium">{t("Admin.Counter.colDate")}</th>
              <th className="px-3 py-2.5 font-medium">{t("Admin.Counter.colCashier")}</th>
              <th className="px-4 py-2.5 text-right font-medium">{t("Admin.Counter.colAmount")}</th>
              <th className="px-4 py-2.5 font-medium">{t("Admin.Counter.colStatus")}</th>
              {isOwner && <th className="px-3 py-2.5 text-right font-medium">{t("Admin.Counter.colActions")}</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loadError && visibleRows.length === 0 ? (
              <tr>
                <td colSpan={colSpan} className="px-4 py-10 text-center">
                  <div role="alert" className="inline-flex flex-col items-center gap-2 text-sm text-destructive">
                    <p>{loadError}</p>
                    <button
                      type="button"
                      onClick={() => void load()}
                      className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted transition"
                    >
                      {t("Admin.Common.retry")}
                    </button>
                  </div>
                </td>
              </tr>
            ) : loading && visibleRows.length === 0 ? (
              <tr>
                <td colSpan={colSpan} className="px-4 py-12 text-center text-muted-foreground">
                  {t("Admin.Common.loading")}
                </td>
              </tr>
            ) : visibleRows.length === 0 ? (
              <TableEmptyState colSpan={colSpan} message={t("Admin.Common.noResults")} />
            ) : (
              visibleRows.map(row)
            )}
          </tbody>
        </table>
      </div>
      {tab === "flagged" && flagged.lines.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">{t("Admin.Counter.flaggedLinesTitle")}</h2>
          <ul className="space-y-1 text-sm">
            {flagged.lines.map((l) => (
              <li key={`${l.sale_id}-${l.line_no}`}>
                <Link href={`/admin/counter/receipt/${l.sale_id}`} className="underline">#{l.counter_sales?.sale_number}</Link>
                {" "}{t("Admin.Counter.linePrefix")} {l.line_no}:
                {l.price_mismatch && ` ${t("Admin.Counter.flagPriceMismatch").replace("{charged}", Number(l.charged_unit_price).toFixed(2)).replace("{list}", Number(l.list_unit_price).toFixed(2))}`}
                {l.reservation_override && ` ${t("Admin.Counter.flagReservationOverride")}`}
                {l.posted_after_count && ` ${t("Admin.Counter.flagPostedAfterCount")}`}
              </li>
            ))}
          </ul>
        </section>
      )}
      {voidTarget && (
        <dialog
          ref={voidDialogRef}
          aria-labelledby={voidTitleId}
          onCancel={(e) => {
            if (pendingId) e.preventDefault();
            else closeVoidDialog();
          }}
          className="m-auto p-0 bg-transparent border-0 max-w-sm w-[calc(100%-2rem)] overscroll-contain backdrop:bg-black/50 backdrop:overflow-hidden backdrop:overscroll-contain"
        >
          <form onSubmit={(e) => void handleConfirmVoid(e)} className="bg-card border border-border rounded-xl p-6 shadow-xl space-y-4">
            <h1 id={voidTitleId} className="font-semibold text-lg">
              {t("Admin.Counter.voidSale")} #{voidTarget.sale_number}
            </h1>
            <div className="space-y-1.5">
              <label htmlFor={voidReasonId} className="block text-sm text-muted-foreground">
                {t("Admin.Counter.voidPrompt").replace("{saleNumber}", String(voidTarget.sale_number))}
              </label>
              <input
                id={voidReasonId}
                type="text"
                value={voidReason}
                onChange={(e) => {
                  setVoidReason(e.target.value);
                  if (voidError) setVoidError(null);
                }}
                disabled={pendingId !== null}
                required
                className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
            {voidError && <p role="alert" className="text-xs text-destructive">{voidError}</p>}
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                autoFocus
                onClick={closeVoidDialog}
                disabled={pendingId !== null}
                className="px-4 py-2 rounded-lg border border-border text-sm font-medium text-muted-foreground hover:bg-muted transition disabled:opacity-50"
              >
                {t("Admin.Common.cancel")}
              </button>
              <button
                type="submit"
                disabled={pendingId !== null || !voidReason.trim()}
                className="px-4 py-2 rounded-lg text-sm font-medium bg-red-500 text-white hover:bg-red-600 transition disabled:opacity-50"
              >
                {pendingId === voidTarget.id ? t("Admin.Common.saving") : t("Admin.Counter.voidSale")}
              </button>
            </div>
          </form>
        </dialog>
      )}
    </div>
  );
}
