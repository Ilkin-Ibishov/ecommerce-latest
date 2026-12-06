import { useCallback, useEffect, useState } from "react";
import { useSearch } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { createClient } from "@/lib/supabase/client";
import { useAdminList, buildAdminListHref } from "@/lib/hooks/useAdminList";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { Pagination } from "@/components/admin/Pagination";
import { SearchInput } from "@/components/admin/SearchInput";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import { CreateDepositModal } from "@/components/admin/CreateDepositModal";
import { AgedReservationsList } from "@/components/admin/AgedReservationsList";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { BookmarkCheck, Plus, CheckCircle, DollarSign, Clock } from "lucide-react";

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

const PAGE_SIZE = 25;

export default function ReservationsPage() {
  const rawSearch = useSearch();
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

  useEffect(() => { loadRole(); }, []);

  const fetcher = useCallback(
    async (args: { offset: number; limit: number; search: string; signal: AbortSignal }) => {
      const ps = new URLSearchParams({
        limit: String(args.limit),
        offset: String(args.offset),
      });
      if (tab === "active") ps.set("status", "active");
      if (args.search.trim()) ps.set("q", args.search.trim());
      const r = await adminFetch(`${apiUrl("/admin/reservations")}?${ps.toString()}`, {
        signal: args.signal,
      });
      const body = await r.json().catch(() => null);
      if (!r.ok) {
        const msg =
          body && typeof body === "object" && "error" in body
            ? String(body.error)
            : `Failed to load reservations (${r.status})`;
        throw new Error(msg);
      }
      if (Array.isArray(body)) {
        return { rows: body as ReservationItem[], count: body.length };
      }
      return {
        rows: (body?.items ?? []) as ReservationItem[],
        count: typeof body?.total === "number" ? body.total : 0,
      };
    },
    [tab],
  );

  const {
    rows: items,
    loading,
    error: listError,
    refetch,
    page,
    totalPages,
    searchInput,
    setSearchInput,
  } = useAdminList<ReservationItem>({
    fetcher,
    basePath: "/admin/reservations",
    pageSize: PAGE_SIZE,
    deps: [tab],
  });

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
      refetch();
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
      refetch();
    } catch (e: unknown) {
      setPayError(e instanceof Error ? e.message : "Payment failed");
    } finally {
      setPaying(false);
    }
  };

  const columns: Column<ReservationItem>[] = [
    {
      key: "hold",
      header: "Hold #",
      className: "font-mono font-medium",
      cell: (r) => r.reservation_number,
    },
    {
      key: "customer",
      header: "Customer",
      cell: (r) => (
        <>
          <p className="font-semibold">{r.customer_name}</p>
          <a href={`tel:${r.customer_phone}`} className="text-muted-foreground hover:underline">{r.customer_phone}</a>
        </>
      ),
    },
    {
      key: "item",
      header: "Item",
      cell: (r) => (
        <>
          <p className="line-clamp-1">{r.product_title ?? r.variant_sku ?? "Variant"}</p>
          <span className="text-[10px] text-muted-foreground font-mono">{r.quantity} unit(s)</span>
        </>
      ),
    },
    {
      key: "agreed",
      header: "Agreed",
      align: "right",
      className: "font-medium",
      cell: (r) => `${Number(r.agreed_price).toFixed(2)} AZN`,
    },
    {
      key: "paid",
      header: "Paid",
      align: "right",
      className: "text-green-600 font-medium",
      cell: (r) => `${Number(r.paid_amount).toFixed(2)} AZN`,
    },
    {
      key: "shortfall",
      header: "Shortfall",
      align: "right",
      className: "font-medium text-amber-600",
      cell: (r) => `${computeShortfall(r.agreed_price, r.paid_amount).toFixed(2)} AZN`,
    },
    {
      key: "state",
      header: "State",
      cell: (r) => (
        <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold ${
          r.effective_status === "fulfilled" ? "bg-green-500/10 text-green-600" :
          r.effective_status === "expired" ? "bg-red-500/10 text-red-600" :
          r.effective_status === "released" ? "bg-muted text-muted-foreground" :
          "bg-primary/10 text-primary"
        }`}>
          {r.effective_status}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Counter Actions",
      align: "right",
      cell: (r) => {
        if (r.effective_status !== "active") return null;
        const shortfall = computeShortfall(r.agreed_price, r.paid_amount);
        return (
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
        );
      },
    },
  ];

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
          <SearchInput
            value={searchInput}
            onChange={setSearchInput}
            placeholder="Search by customer phone, name, hold #…"
            debounceMs={0}
          />

          <DataTable<ReservationItem>
            columns={columns}
            rows={items}
            loading={loading}
            error={listError}
            onRetry={refetch}
            getRowKey={(r) => r.id}
            empty={<TableEmptyState colSpan={8} message="No reservations found." />}
          />

          <Pagination
            page={page}
            totalPages={totalPages}
            buildHref={(p) => buildAdminListHref("/admin/reservations", rawSearch, { page: p })}
          />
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

      <CreateDepositModal open={createOpen} onClose={() => setCreateOpen(false)} onCreated={refetch} />
    </div>
  );
}
