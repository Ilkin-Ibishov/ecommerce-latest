import { useCallback, useRef, useState } from "react";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";
import { useSearch } from "wouter";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useAdminRole } from "@/lib/hooks/useAdminRole";
import { useI18n } from "@/lib/i18n/context";
import { useAdminList, buildAdminListHref } from "@/lib/hooks/useAdminList";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { Pagination } from "@/components/admin/Pagination";
import { SearchInput } from "@/components/admin/SearchInput";
import { TableEmptyState } from "@/components/admin/TableEmptyState";
import { CreateDepositModal } from "@/components/admin/CreateDepositModal";
import { AgedReservationsList } from "@/components/admin/AgedReservationsList";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Plus, CheckCircle, DollarSign, Clock } from "lucide-react";
import { DepositMethodPicker, type DepositMethod } from "@/components/admin/cash/DepositMethodPicker";

import { dButtonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { UnderlineTabs } from "@/components/ui/underline-tabs";
import { Badge } from "@/components/ui/badge";
import { Money } from "@/components/ui/money";
import { formatAzn } from "@/lib/format-money";
import type { Tone } from "@/lib/design/tones";

// #943 A5: a hold waiting for the customer is work on its way; collected is done; run out is a problem.
const RESERVATION_TONE: Record<string, Tone> = { active: "progress", fulfilled: "success", expired: "danger", released: "info" };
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
  const { t } = useI18n();
  const tRef = useRef(t); // keeps fetcher stable across provider re-renders
  tRef.current = t;
  const { can, allows } = useAdminRole();
  // #541: the aged list and releasing need refunds.approve; holds, payments and pickup orders.manage|counter.manage.
  const approves = can("refunds.approve");
  const works = allows("orders.manage|counter.manage");
  const rawSearch = useSearch();
  const [tab, setTab] = useState<"active" | "aged" | "all">("active");
  const [createOpen, setCreateOpen] = useState(false);
  const [payModal, setPayModal] = useState<{ id: string; agreed: number; paid: number } | null>(null);
  const [payMethod, setPayMethod] = useState<DepositMethod>("cash");
  const [payAmount, setPayAmount] = useState("");
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [fulfillingId, setFulfillingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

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
            : `${tRef.current("Admin.Reservations.loadFailed")} (${r.status})`;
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
      if (!confirm(t("Admin.Reservations.collectConfirm").replace("{amount}", shortfall.toFixed(2)))) return;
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
        throw new Error(j.error || t("Admin.Reservations.fulfilFailed"));
      }
      refetch();
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : t("Admin.Reservations.fulfilFailed"));
    } finally {
      setFulfillingId(null);
    }
  };

  const handlePartialPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModal || paying) return;
    const amt = parseFloat(payAmount);
    if (isNaN(amt) || amt <= 0) {
      setPayError(t("Admin.Reservations.invalidAmount"));
      return;
    }
    setPaying(true);
    setPayError(null);
    try {
      const res = await adminFetch(apiUrl(`/admin/reservations/${payModal.id}/payment`), {
        method: "POST",
        body: JSON.stringify({ amount: amt, payment_method: payMethod }),
      });
      if (!res.ok) {
        const j: { error?: string } = await res.json().catch(() => ({}));
        throw new Error(j.error || t("Admin.Reservations.paymentFailed"));
      }
      setPayModal(null);
      setPayAmount("");
      setPayMethod("cash");
      refetch();
    } catch (e: unknown) {
      setPayError(e instanceof Error ? e.message : t("Admin.Reservations.paymentFailed"));
    } finally {
      setPaying(false);
    }
  };

  const stateBadge = (r: ReservationItem) => (
    <Badge variant={RESERVATION_TONE[r.effective_status] ?? "info"}>
      {r.effective_status in RESERVATION_TONE ? t(`Admin.Reservations.status_${r.effective_status}`) : r.effective_status}
    </Badge>
  );
  const openPay = (r: ReservationItem) => {
    setPayError(null);
    setPayModal({ id: r.id, agreed: Number(r.agreed_price), paid: Number(r.paid_amount) });
    setPayAmount(String(computeShortfall(r.agreed_price, r.paid_amount)));
  };

  const columns: Column<ReservationItem>[] = [
    {
      key: "hold",
      header: t("Admin.Reservations.colHold"),
      className: "font-mono font-medium",
      cell: (r) => r.reservation_number,
    },
    {
      key: "customer",
      header: t("Admin.Reservations.colCustomer"),
      cell: (r) => (
        <>
          <p className="font-semibold">{r.customer_name}</p>
          <a href={`tel:${r.customer_phone}`} className="text-muted-foreground hover:underline">{r.customer_phone}</a>
        </>
      ),
    },
    {
      key: "item",
      header: t("Admin.Reservations.colItem"),
      cell: (r) => (
        <>
          <p className="line-clamp-1">{r.product_title ?? r.variant_sku ?? t("Admin.Reservations.variantFallback")}</p>
          <span className="text-[10px] text-muted-foreground font-mono">{t("Admin.Reservations.units").replace("{count}", String(r.quantity))}</span>
        </>
      ),
    },
    {
      key: "agreed",
      header: t("Admin.Reservations.colAgreed"),
      align: "right",
      className: "font-medium",
      cell: (r) => `${Number(r.agreed_price).toFixed(2)} AZN`,
    },
    {
      key: "paid",
      header: t("Admin.Reservations.colPaid"),
      align: "right",
      className: "text-success font-medium",
      cell: (r) => `${Number(r.paid_amount).toFixed(2)} AZN`,
    },
    {
      key: "shortfall",
      header: t("Admin.Reservations.colShortfall"),
      align: "right",
      className: "font-medium text-warning",
      cell: (r) => `${computeShortfall(r.agreed_price, r.paid_amount).toFixed(2)} AZN`,
    },
    {
      key: "state",
      header: t("Admin.Reservations.colState"),
      cell: (r) => stateBadge(r),
    },
    {
      key: "actions",
      header: t("Admin.Reservations.colActions"),
      align: "right",
      cell: (r) => {
        if (r.effective_status !== "active" || !works) return null;
        return (
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => handlePayAndCollect(r)}
              disabled={fulfillingId !== null}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-primary text-primary-foreground font-semibold hover:bg-primary/90 shadow-sm disabled:opacity-50"
              title={t("Admin.Reservations.payCollectTitle")}
            >
              <CheckCircle size={11} /> {fulfillingId === r.id ? t("Admin.Reservations.processing") : t("Admin.Reservations.payCollect")}
            </button>
            <button
              type="button"
              disabled={fulfillingId !== null}
              onClick={() => openPay(r)}
              className="inline-flex items-center gap-0.5 px-2 py-1 rounded border border-border hover:bg-muted text-muted-foreground disabled:opacity-50"
            >
              <DollarSign size={11} /> {t("Admin.Reservations.pay")}
            </button>
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={t("Admin.Reservations.title")}
        subtitle={t("Admin.Reservations.subtitle")}
        actions={works && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className={dButtonVariants()}
          >
            <Plus size={14} /> {t("Admin.Reservations.newDeposit")}
          </button>
        )}
      />

      <UnderlineTabs
        ariaLabel={t("Admin.Reservations.title")}
        active={tab}
        items={[
          { key: "active", label: t("Admin.Reservations.tabActive"), onSelect: () => setTab("active") },
          ...(approves ? [{ key: "aged", label: <span className="inline-flex items-center gap-1"><Clock size={13} aria-hidden="true" /> {t("Admin.Reservations.tabAged")}</span>, onSelect: () => setTab("aged") }] : []),
          { key: "all", label: t("Admin.Reservations.tabAll"), onSelect: () => setTab("all") },
        ]}
      />

      {actionError && (
        <Notice tone="danger">{actionError}</Notice>
      )}

      {tab === "aged" && approves ? (
        <AgedReservationsList canRelease={approves} />
      ) : (
        <div className="space-y-4">
          <SearchInput
            value={searchInput}
            onChange={setSearchInput}
            placeholder={t("Admin.Reservations.searchPlaceholder")}
            debounceMs={0}
          />

          <DataTable<ReservationItem>
            columns={columns}
            rows={items}
            loading={loading}
            error={listError}
            onRetry={refetch}
            getRowKey={(r) => r.id}
            mobileRow={(r) => {
              const active = r.effective_status === "active" && works;
              const left = computeShortfall(r.agreed_price, r.paid_amount);
              return {
                title: r.customer_name,
                onOpen: active ? () => openPay(r) : undefined,
                amount: <Money value={Number(r.agreed_price)} />,
                aside: stateBadge(r),
                meta: [
                  <a key="tel" href={`tel:${r.customer_phone}`} className="underline-offset-2 hover:underline">{r.customer_phone}</a>,
                  r.reservation_number,
                  `${r.product_title ?? r.variant_sku ?? t("Admin.Reservations.variantFallback")} · ${t("Admin.Reservations.units").replace("{count}", String(r.quantity))}`,
                  left > 0 ? `${t("Admin.Reservations.colShortfall")}: ${formatAzn(left)}` : null,
                ],
                footer: active ? (
                  <>
                    <button type="button" disabled={fulfillingId !== null} onClick={() => openPay(r)} className={dButtonVariants({ variant: "outline" })}>
                      {t("Admin.Reservations.pay")}
                    </button>
                    <button type="button" disabled={fulfillingId !== null} onClick={() => handlePayAndCollect(r)} className={dButtonVariants({ variant: "outline" })}>
                      {fulfillingId === r.id ? t("Admin.Reservations.processing") : t("Admin.Reservations.payCollect")}
                    </button>
                  </>
                ) : undefined,
              };
            }}
            empty={<TableEmptyState colSpan={8} message={t("Admin.Reservations.empty")} />}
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
        <DialogContent className="sm:max-w-xs" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle>{t("Admin.Reservations.partialTitle")}</DialogTitle>
          </DialogHeader>
          {payModal && (
            <form onSubmit={handlePartialPayment} className="space-y-3 text-xs">
              <p className="text-muted-foreground">
                {t("Admin.Reservations.agreedPaid").replace("{agreed}", payModal.agreed.toFixed(2)).replace("{paid}", payModal.paid.toFixed(2))}
              </p>
              {payError && (
                <div role="alert" className="p-2 rounded bg-destructive/10 text-destructive">
                  {payError}
                </div>
              )}
              <div>
                <label htmlFor="reservation-payment-amount" className="block mb-1 font-medium">
                  {t("Admin.Reservations.payAmount")}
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
              <DepositMethodPicker value={payMethod} onChange={setPayMethod} disabled={paying} />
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
                  {t("Admin.Common.cancel")}
                </button>
                <button
                  type="submit"
                  disabled={paying}
                  className={dButtonVariants()}
                >
                  {paying ? t("Admin.Reservations.recording") : t("Admin.Reservations.recordPayment")}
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
