import { useEffect, useMemo, useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch, adminJson } from "@/lib/admin-fetch";
import { buildPayments, toCents, usesDebt, type PaymentChoice, type PaymentLeg, type PaymentProblem, type SplitAmounts } from "./payments";
import {
  groupInstallmentCards,
  installmentEligibility,
  loadLastTerminalId,
  saveLastTerminalId,
  type TillChannel,
} from "./payment-channels-till";
import type { RemainderMethod } from "./TillChannelPicker";
import type { TillCustomer } from "./till-customers";
import type { CartLine } from "./types";

interface QuoteState {
  key: string;
  markup: number;
  status: "idle" | "loading" | "ready" | "error";
}

// The till's payment state (S6 + #407 PR 4): method, split, debt customer, POS terminal (U3), installment plan (BR-10),
// and fail-closed AZN-only markup quote from POST /admin/counter/installment-quote (BR-13, U5).
export function useTillPayment(total: number, lines: CartLine[] = [], nets: number[] = []) {
  const [choice, setChoice] = useState<PaymentChoice>("cash");
  const [split, setSplit] = useState<SplitAmounts>({});
  const [customer, setCustomer] = useState<TillCustomer | null>(null);
  const [cardToCardLabel, setCardToCardLabel] = useState("");
  const [allowZeroPriceSale, setAllowZeroPriceSale] = useState(false);

  const [channels, setChannels] = useState<TillChannel[]>([]);
  const [lastTerminalId, setLastTerminalId] = useState<string | null>(() => loadLastTerminalId());
  const [terminalId, setTerminalId] = useState<string | null>(null);
  const [cardLabel, setCardLabel] = useState<string | null>(null);
  const [installmentChannelId, setInstallmentChannelId] = useState<string | null>(null);
  const [remainderMethod, setRemainderMethod] = useState<RemainderMethod>("cash");
  const [quote, setQuote] = useState<QuoteState>({ key: "", markup: 0, status: "idle" });

  useEffect(() => {
    adminFetch(apiUrl("/admin/counter/settings"))
      .then((r) => (r.ok ? r.json() : null))
      .then((s: { card_to_card_label?: string | null; allow_zero_price_sale?: boolean } | null) => {
        setCardToCardLabel(s?.card_to_card_label ?? "");
        setAllowZeroPriceSale(s?.allow_zero_price_sale === true);
      })
      .catch(() => {});

    adminJson<{ channels?: TillChannel[] }>(apiUrl("/admin/payment-channels"))
      .then((res) => {
        const list = (res.channels ?? []).filter((c) => c.active);
        setChannels(list);
        const posList = list.filter((c) => c.kind === "pos");
        const stored = loadLastTerminalId();
        setLastTerminalId(stored);
        setTerminalId(posList.find((p) => p.id === stored)?.id ?? posList[0]?.id ?? null);
      })
      .catch(() => {});
  }, []);

  const terminals = useMemo(() => channels.filter((c) => c.kind === "pos"), [channels]);
  const installmentPlans = useMemo(() => channels.filter((c) => c.kind === "installment"), [channels]);
  const cardGroups = useMemo(() => groupInstallmentCards(installmentPlans, terminalId), [installmentPlans, terminalId]);
  const selectedGroup = useMemo(() => cardGroups.find((g) => g.label === cardLabel) ?? cardGroups[0] ?? null, [cardGroups, cardLabel]);
  const selectedPlan = useMemo(() => selectedGroup?.plans.find((p) => p.id === installmentChannelId) ?? null, [selectedGroup, installmentChannelId]);

  useEffect(() => {
    if (choice !== "installment" || !selectedGroup) {
      if (choice !== "installment") setInstallmentChannelId(null);
      return;
    }
    if (selectedGroup.plans.some((p) => p.id === installmentChannelId)) return;
    const firstEligible =
      selectedGroup.plans.find((p) => (p.term_months ? installmentEligibility(lines, nets, p.term_months).eligibleCents > 0 : false))
      ?? selectedGroup.plans[0];
    setInstallmentChannelId(firstEligible?.id ?? null);
  }, [choice, selectedGroup, installmentChannelId, lines, nets]);

  const elig = useMemo(() => {
    if (choice !== "installment" || !selectedPlan?.term_months) return null;
    return installmentEligibility(lines, nets, selectedPlan.term_months);
  }, [choice, selectedPlan, lines, nets]);

  const instPrincipal = elig ? elig.eligibleCents / 100 : 0;
  const quoteKey = choice === "installment" && selectedPlan && instPrincipal > 0
    ? `${selectedPlan.id}:${instPrincipal.toFixed(2)}`
    : "";

  // Fail-closed AZN-only markup quote (never exposes markup_pct — BR-13, never falls back to 0 on error — U5).
  useEffect(() => {
    if (!quoteKey || !selectedPlan) {
      setQuote({ key: "", markup: 0, status: "idle" });
      return;
    }
    const controller = new AbortController();
    setQuote({ key: quoteKey, markup: 0, status: "loading" });
    adminJson<{ markup_amount?: number }>(apiUrl("/admin/counter/installment-quote"), {
      method: "POST",
      body: JSON.stringify({ channel_id: selectedPlan.id, amount: instPrincipal }),
      signal: controller.signal,
    })
      .then((q) => {
        if (!controller.signal.aborted) {
          setQuote({ key: quoteKey, markup: Number(q.markup_amount ?? 0), status: "ready" });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setQuote({ key: quoteKey, markup: 0, status: "error" });
        }
      });
    return () => controller.abort();
  }, [quoteKey, selectedPlan, instPrincipal]);

  const quotePending = Boolean(quoteKey) && (quote.key !== quoteKey || quote.status === "loading");
  const quoteFailed = Boolean(quoteKey) && quote.key === quoteKey && quote.status === "error";
  const markupAmount = choice === "installment" && quote.key === quoteKey && quote.status === "ready" ? quote.markup : 0;
  const splitHasCard = choice === "split" && (toCents(split.card) ?? 0) > 0;

  const { legs, problem } = useMemo((): { legs: PaymentLeg[]; problem: PaymentProblem } => {
    if (choice === "installment") {
      if (!selectedPlan || !elig) return { legs: [], problem: "plan_required" };
      if (lines.length > 0 && elig.eligibleCents <= 0) return { legs: [], problem: "installment_ineligible" };
      if (quoteFailed) return { legs: [], problem: "quote_error" };
      if (quotePending) return { legs: [], problem: "quote_loading" };
      const remCents = Math.max(0, Math.round(total * 100) - elig.eligibleCents);
      const out: PaymentLeg[] = [{ method: "installment", amount: instPrincipal, channel_id: selectedPlan.id }];
      if (remCents > 0) {
        if (remainderMethod === "card" && terminals.length > 1 && !terminalId) {
          return { legs: [], problem: "terminal_required" };
        }
        const remLeg: PaymentLeg = { method: remainderMethod, amount: remCents / 100 };
        if (remainderMethod === "card" && terminalId) remLeg.channel_id = terminalId;
        out.push(remLeg);
      }
      return { legs: out, problem: null };
    }

    const base = buildPayments(choice, total, split, customer !== null);
    if (base.problem) return base;
    if ((choice === "card" || splitHasCard) && terminals.length > 1 && !terminalId) {
      return { legs: [], problem: "terminal_required" };
    }
    const mapped = base.legs.map((l): PaymentLeg =>
      l.method === "card" && terminalId ? { ...l, channel_id: terminalId } : l,
    );
    return { legs: mapped, problem: null };
  }, [choice, total, split, customer, selectedPlan, elig, lines.length, quoteFailed, quotePending, instPrincipal, remainderMethod, terminalId, terminals.length, splitHasCard]);

  const debtAmount = choice === "debt" ? total : choice === "split" ? (toCents(split.debt) ?? 0) / 100 : 0;
  const displayTotal = choice === "installment" ? Math.round((total + markupAmount) * 100) / 100 : total;
  const usesTerminal = legs.some((l) => l.method === "card" || l.method === "installment");

  return {
    choice, setChoice, split, setSplit, customer, setCustomer, cardToCardLabel, allowZeroPriceSale,
    terminals, installmentPlans, terminalId, lastTerminalId,
    selectTerminal: (id: string) => setTerminalId(id),
    cardLabel: selectedGroup?.label ?? cardLabel, setCardLabel,
    installmentChannelId, setInstallmentChannelId,
    remainderMethod, setRemainderMethod,
    markupAmount, quotePending, quoteFailed, splitHasCard,
    displayTotal, usesTerminal,
    legs, problem, debtAmount, needsCustomer: usesDebt(choice, split),
    rememberTerminal: () => {
      if (terminalId && usesTerminal) {
        saveLastTerminalId(terminalId);
        setLastTerminalId(terminalId);
      }
    },
    reset: () => {
      setChoice("cash");
      setSplit({});
      setCustomer(null);
      setQuote({ key: "", markup: 0, status: "idle" });
      setRemainderMethod("cash");
    },
  };
}

export type TillPayment = ReturnType<typeof useTillPayment>;
