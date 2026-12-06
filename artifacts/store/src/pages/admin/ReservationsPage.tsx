import { useState, useEffect } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { createClient } from "@/lib/supabase/client";
import { CreateDepositModal } from "@/components/admin/CreateDepositModal";
import { AgedReservationsList } from "@/components/admin/AgedReservationsList";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BookmarkCheck, Plus, Search, CheckCircle, DollarSign, Clock } from "lucide-react";

interface ReservationItem {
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
  expires_at: string | null;
  product_title?: string | null;
  variant_sku?: string | null;
}

const roundCurrency = (n: number) => Math.round(n * 100) / 100;
const computeShortfall = (agreed: number, paid: number) =>
  roundCurrency(Math.max(0, Number(agreed) - Number(paid)));

export default function ReservationsPage() {
  const [items, setItems] = useState<ReservationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<"active" | "aged" | "all">("active");
  const [createOpen, setCreateOpen] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [payModal, setPayModal] = useState<{ id: string; agreed: number; paid: number } | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [fulfillingId, setFulfillingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadRole = async () => {
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { data } = await supabase.from("users").select("role").eq("id", user.id).single();
    if (data?.role === "admin") setIsOwner(true);
  };

  const loadReservations = () => {
    setLoading(true);
    setActionError(null);
    adminFetch(apiUrl(`/admin/reservations${tab === "active" ? "?status=active" : ""}`))
      .then(async (r) => {
        const body = await r.json().catch(() => null);
        if (!r.ok) {
          const msg = body && typeof body === "object" && "error" in body ? String(body.error) : `Failed to load reservations (${r.status})`;
          throw new Error(msg);
        }
        return Array.isArray(body) ? body : [];
      })
      .then((data) => {
        setItems(data);
        setLoading(false);
      })
      .catch((e: unknown) => {
        setActionError(e instanceof Error ? e.message : "Failed to load reservations");
        setLoading(false);
      });
  };

  useEffect(() => { loadRole(); }, []);
  useEffect(() => { if (tab !== "aged") loadReservations(); }, [tab]);

  const handlePayAndCollect = async (res: ReservationItem) => {
    if (fulfillingId !== null) return;
    const shortfall = computeShortfall(res.agreed_price, res.paid_amount);
    if (shortfall > 0) {
      if (!confirm(`Collect final balance of ${shortfall.toFixed(2)} AZN and fulfil reservation?`)) return;
    }
    setFulfillingId(res.id);
    setActionError(null);
    try {
      const response = await adminFetch(apiUrl(`/admin/reservations/${res.id}/fulfil`), {
        method: "POST",
        body: JSON.stringify({ final_payment: shortfall }),
      });
      if (!response.ok) {
        const j: { error?: string } = await response.json().catch(() => ({}));
        throw new Error(j.error || "Fulfilment failed");
      }
      loadReservations();
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : "Fulfilment failed");
    } finally {
      setFulfillingId(null);
    }
  };

  const handlePartialPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModal || paying) return;
    const amt = parseFloat(payAmount);
    if (isNaN(amt) || amt <= 0) {
      setPayError("Invalid payment amount");
      return;
    }
    setPaying(true);
    setPayError(null);
    try {
      const res = await adminFetch(apiUrl(`/admin/reservations/${payModal.id}/payment`), {
        method: "POST",
        body: JSON.stringify({ amount: amt }),
      });
      if (!res.ok) {
        const j: { error?: string } = await res.json().catch(() => ({}));
        throw new Error(j.error || "Payment failed");
      }
      setPayModal(null);
      setPayAmount("");
      loadReservations();
    } catch (e: unknown) {
      setPayError(e instanceof Error ? e.message : "Payment failed");
    } finally {
      setPaying(false);
    }
  };

  const filtered = items.filter((r) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return r.customer_name.toLowerCase().includes(q) ||
      r.customer_phone.includes(q) ||
      r.reservation_number.toLowerCase().includes(q) ||
      (r.variant_sku?.toLowerCase().includes(q) ?? false);
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <BookmarkCheck className="text-primary" />
            Deposits & Customer Holds
          </h1>
          <p className="text-xs text-muted-foreground">Fast counter reservation management, pay-and-collect, and aged stock holds.</p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition shadow-sm"
        >
          <Plus size={14} /> New Counter Deposit (&lt; 1 min)
        </button>
      </div>

      <div className="flex gap-2 border-b border-border">
        <button
          type="button"
          onClick={() => setTab("active")}
          className={`pb-2 px-3 text-xs font-semibold border-b-2 transition ${tab === "active" ? "border-primary text-primary" : "border-transparent text-muted-foreground"}`}
        >
          Active Counter Holds
        </button>
        <button
          type="button"
          onClick={() => setTab("aged")}
          className={`pb-2 px-3 text-xs font-semibold border-b-2 transition flex items-center gap-1 ${tab === "aged" ? "border-primary text-primary" : "border-transparent text-muted-foreground"}`}
        >
          <Clock size={13} /> Owner's Aged Holds
        </button>
        <button
          type="button"
          onClick={() => setTab("all")}
          className={`pb-2 px-3 text-xs font-semibold border-b-2 transition ${tab === "all" ? "border-primary text-primary" : "border-transparent text-muted-foreground"}`}
        >
          All History
        </button>
      </div>

      {actionError && (
        <div role="alert" className="p-3 text-xs rounded-lg bg-destructive/10 text-destructive">
          {actionError}
        </div>
      )}

      {tab === "aged" ? (
        <AgedReservationsList isOwner={isOwner} />
      ) : (
        <div className="space-y-4">
          <div className="relative max-w-sm">
            <Search size={14} className="absolute left-3 top-2.5 text-muted-foreground" />
            <input
              type="search"
              aria-label="Search by customer phone, name, or hold number"
              placeholder="Search by customer phone, name, hold #…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-border bg-background text-xs"
            />
          </div>

          <div className="border border-border rounded-xl bg-card overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-muted-foreground text-left">
                  <th className="px-3 py-2.5">Hold #</th>
                  <th className="px-3 py-2.5">Customer</th>
                  <th className="px-3 py-2.5">Item</th>
                  <th className="px-3 py-2.5 text-right">Agreed</th>
                  <th className="px-3 py-2.5 text-right">Paid</th>
                  <th className="px-3 py-2.5 text-right">Shortfall</th>
                  <th className="px-3 py-2.5 text-center">State</th>
                  <th className="px-3 py-2.5 text-right">Counter Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={8} className="p-4 text-center text-muted-foreground">Loading deposits…</td></tr>
                ) : filtered.length === 0 ? (
                  <tr><td colSpan={8} className="p-4 text-center text-muted-foreground">No reservations found.</td></tr>
                ) : filtered.map((r) => {
                  const shortfall = computeShortfall(r.agreed_price, r.paid_amount);
                  const isActive = r.effective_status === "active";
                  return (
                    <tr key={r.id} className="border-b border-border/50 hover:bg-muted/20">
                      <td className="px-3 py-2 font-mono font-medium">{r.reservation_number}</td>
                      <td className="px-3 py-2">
                        <p className="font-semibold">{r.customer_name}</p>
                        <a href={`tel:${r.customer_phone}`} className="text-muted-foreground hover:underline">{r.customer_phone}</a>
                      </td>
                      <td className="px-3 py-2">
                        <p className="line-clamp-1">{r.product_title ?? r.variant_sku ?? "Variant"}</p>
                        <span className="text-[10px] text-muted-foreground font-mono">{r.quantity} unit(s)</span>
                      </td>
                      <td className="px-3 py-2 text-right font-medium">{Number(r.agreed_price).toFixed(2)} AZN</td>
                      <td className="px-3 py-2 text-right text-green-600 font-medium">{Number(r.paid_amount).toFixed(2)} AZN</td>
                      <td className="px-3 py-2 text-right font-medium text-amber-600">{shortfall.toFixed(2)} AZN</td>
                      <td className="px-3 py-2 text-center">
                        <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          r.effective_status === "fulfilled" ? "bg-green-500/10 text-green-600" :
                          r.effective_status === "expired" ? "bg-red-500/10 text-red-600" :
                          r.effective_status === "released" ? "bg-muted text-muted-foreground" :
                          "bg-primary/10 text-primary"
                        }`}>
                          {r.effective_status}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        {isActive && (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handlePayAndCollect(r)}
                              disabled={fulfillingId !== null}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-green-600 text-white font-semibold hover:bg-green-700 shadow-sm disabled:opacity-50"
                              title="1-click pay shortfall and release goods"
                            >
                              <CheckCircle size={11} /> {fulfillingId === r.id ? "Processing…" : "Pay & Collect"}
                            </button>
                            <button
                              type="button"
                              disabled={fulfillingId !== null}
                              onClick={() => {
                                setPayError(null);
                                setPayModal({ id: r.id, agreed: Number(r.agreed_price), paid: Number(r.paid_amount) });
                                setPayAmount(String(shortfall));
                              }}
                              className="inline-flex items-center gap-0.5 px-2 py-1 rounded border border-border hover:bg-muted text-muted-foreground disabled:opacity-50"
                            >
                              <DollarSign size={11} /> Pay
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Dialog
        open={Boolean(payModal)}
        onOpenChange={(isOpen) => {
          if (!isOpen && !paying) {
            setPayModal(null);
            setPayError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Record Partial Payment</DialogTitle>
          </DialogHeader>
          {payModal && (
            <form onSubmit={handlePartialPayment} className="space-y-3 text-xs">
              <p className="text-muted-foreground">
                Agreed: {payModal.agreed.toFixed(2)} AZN | Paid: {payModal.paid.toFixed(2)} AZN
              </p>
              {payError && (
                <div role="alert" className="p-2 rounded bg-destructive/10 text-destructive">
                  {payError}
                </div>
              )}
              <div>
                <label htmlFor="reservation-payment-amount" className="block mb-1 font-medium">
                  Payment Amount (AZN)
                </label>
                <input
                  id="reservation-payment-amount"
                  name="amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={computeShortfall(payModal.agreed, payModal.paid)}
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  disabled={paying}
                  className="w-full px-2.5 py-1.5 rounded border border-border bg-background"
                  required
                  autoFocus
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <button
                  type="button"
                  disabled={paying}
                  onClick={() => {
                    setPayModal(null);
                    setPayError(null);
                  }}
                  className="px-3 py-1 rounded border border-border disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={paying}
                  className="px-3 py-1 rounded bg-primary text-primary-foreground font-semibold disabled:opacity-50"
                >
                  {paying ? "Recording…" : "Record Payment"}
                </button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <CreateDepositModal open={createOpen} onClose={() => setCreateOpen(false)} onCreated={loadReservations} />
    </div>
  );
}
