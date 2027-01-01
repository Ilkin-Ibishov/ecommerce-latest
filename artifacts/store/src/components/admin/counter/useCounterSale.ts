import { useEffect, useRef, useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { useI18n } from "@/lib/i18n/context";
import { APPROVAL_REASON_KEYS, type CartLine, type Outcome } from "@/components/admin/counter/types";
import type { PaymentLeg } from "@/components/admin/counter/payments";
import { computeChange } from "@/components/admin/counter/counter-input";
import { counterSaleErrorKey } from "@/components/admin/counter/counterSaleError";
import { countsToSend } from "@/components/admin/counter/till-checks";
import { captureEvent } from "@/lib/posthog";

interface SaleInput {
  lines: CartLine[];
  displayedTotal: number;
  legs: PaymentLeg[];
  customerId: string | null;
  discount: string; // the sale discount; a seller's counts toward the owner's limit (S6 AC 9)
  tenderedAmount: string;
  note?: string;
  // Clears the cart, discount and tender once the server has the sale.
  onPosted: () => void;
  // A held sale the seller withdrew: the till gets its cart back to ring again (S6 AC 12).
  onWithdrawn: (lines: CartLine[]) => void;
}


// Posting a counter sale. After Complete the cart is frozen until the outcome is known, and a
// retry resends the same id (design note Q2, audit A10.2).
export function useCounterSale({ lines, displayedTotal, legs, customerId, discount, tenderedAmount, note, onPosted, onWithdrawn }: SaleInput) {
  const { t } = useI18n();
  const [saleId, setSaleId] = useState(() => crypto.randomUUID());
  const [pending, setPending] = useState(false); // Complete sent, outcome unknown
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [showConfirm, setShowConfirm] = useState(false);
  const [completedReceipt, setCompletedReceipt] = useState<{ id: string; tendered?: number | null; change?: number | null } | null>(null);
  const soldAtRef = useRef<string | null>(null);
  const sentLinesRef = useRef<CartLine[]>([]);

  useEffect(() => {
    if (!pending) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [pending]);

  const complete = async () => {
    setPending(true);
    setOutcome(null);
    const counts = countsToSend(lines);
    sentLinesRef.current = lines;
    try {
      const res = await adminFetch(apiUrl("/admin/counter/sales"), {
        method: "POST",
        body: JSON.stringify({
          id: saleId, sold_at: (soldAtRef.current ??= new Date().toISOString()), payments: legs,
          ...(customerId ? { customer_id: customerId } : {}),
          ...(note?.trim() ? { note: note.trim() } : {}),
          owner_discount: Number(discount) || 0, displayed_total: displayedTotal,
          lines: lines.map((l) => ({
            variant_id: l.variant_id, quantity: l.quantity, charged_unit_price: l.unit_price,
            ...(counts.has(l.key) ? { counted_quantity: counts.get(l.key) } : {}),
            ...(l.discount ? { discount_type: l.discount.type, discount_value: l.discount.value } : {}),
          })),
        }),
      });
      const data = (await res.json().catch(() => null)) ?? {};
      if (!res.ok) {
        if (res.status >= 500) {
          console.error(data.error);
          setFailedAttempts((n) => n + 1);
          setShowConfirm(false);
          setOutcome({ kind: "error", text: t("Admin.Counter.networkError") });
          return;
        }
        if (data.code === "ST020") {
          setShowConfirm(false);
          setOutcome({ kind: "error", text: t("Admin.Counter.alreadyRecorded") });
          setSaleId(crypto.randomUUID());
          soldAtRef.current = null;
          setPending(false);
          setFailedAttempts(0);
          return;
        }
        soldAtRef.current = null;
        setPending(false);
        setShowConfirm(false);
        console.error(data.error);
        setOutcome({ kind: "error", text: t(counterSaleErrorKey(res.status, data.code, data.error)) });
        return;
      }
      if (!data.sale_number || !data.id) {
        setShowConfirm(false);
        setOutcome({ kind: "error", text: t("Admin.Counter.networkError") });
        setFailedAttempts((n) => n + 1);
        return;
      }
      const serverTotal = Number(data.total_amount);
      const { change: serverChange } = computeChange(tenderedAmount, serverTotal);
      const tNum = parseFloat(tenderedAmount);
      const isCash = legs.length === 1 && legs[0].method === "cash";
      const finalTendered = isCash && !isNaN(tNum) ? tNum : null;
      const finalChange = finalTendered !== null && serverTotal === displayedTotal ? serverChange : null;

      setShowConfirm(false);
      const reasons: string[] = Array.isArray(data.approval_reasons) ? data.approval_reasons : [];
      const held = data.status === "needs_owner" && data.needs_owner_reason === "approval";
      setOutcome(held
        ? {
          kind: "needs_owner", saleId: data.id, withdrawable: true,
          text: t("Admin.Counter.saleHeldForApproval").replace("{saleNumber}", String(data.sale_number))
            .replace("{reasons}", reasons.map((r) => t(APPROVAL_REASON_KEYS[r] ?? r)).join(", ")),
        }
        : data.status === "needs_owner"
        ? { kind: "needs_owner", text: t("Admin.Counter.saleNeedsOwner").replace("{saleNumber}", String(data.sale_number)), saleId: data.id }
        : { kind: "posted", text: t("Admin.Counter.salePosted").replace("{saleNumber}", String(data.sale_number)), saleId: data.id });
      if (data.status !== "needs_owner") {
        setCompletedReceipt({ id: data.id, tendered: finalTendered, change: finalChange });
      }
      captureEvent("admin_counter_sale_completed", {
        status: data.status === "needs_owner" ? "needs_owner" : "posted",
        payment_count: legs.length,
        line_count: lines.length,
      });
      onPosted();
      setSaleId(crypto.randomUUID());
      soldAtRef.current = null;
      setPending(false);
      setFailedAttempts(0);
    } catch {
      setFailedAttempts((n) => n + 1);
      setShowConfirm(false);
      setOutcome({ kind: "error", text: t("Admin.Counter.networkError") });
    }
  };

  const handleOpenConfirm = () => {
    if (pending && outcome?.kind === "error") {
      void complete();
      return;
    }
    setShowConfirm(true);
  };

  const discardAttempt = () => {
    setSaleId(crypto.randomUUID());
    soldAtRef.current = null;
    setPending(false);
    setShowConfirm(false);
    setFailedAttempts(0);
    setOutcome({ kind: "error", text: t("Admin.Counter.discardedCheckSales") });
  };

  // The seller takes back a sale that waits for the owner's approval; the server voids it (S6 AC 12).
  const withdraw = async (id: string) => {
    const res = await adminFetch(apiUrl(`/admin/counter/sales/${id}/withdraw`), { method: "POST" }).catch(() => null);
    if (!res?.ok) {
      setOutcome({ kind: "error", text: t("Admin.Counter.withdrawFailed") });
      return;
    }
    setCompletedReceipt(null);
    setOutcome({ kind: "needs_owner", text: t("Admin.Counter.saleWithdrawn") });
    onWithdrawn(sentLinesRef.current);
  };

  return {
    withdraw, saleId, pending, outcome, setOutcome, showConfirm, setShowConfirm, completedReceipt, setCompletedReceipt,
    canDiscard: pending && outcome?.kind === "error" && failedAttempts >= 3,
    complete, handleOpenConfirm, discardAttempt,
  };
}
