import { useEffect, useState } from "react";
import { apiUrl } from "@/lib/api";
import { adminFetch } from "@/lib/admin-fetch";
import { buildPayments, toCents, usesDebt, type PaymentChoice, type SplitAmounts } from "./payments";
import type { TillCustomer } from "./till-customers";

// The till's payment state (S6 design note §5): the method or split, the split amounts, the debt customer,
// and the card-to-card label the owner set in Settings.
export function useTillPayment(total: number) {
  const [choice, setChoice] = useState<PaymentChoice>("cash");
  const [split, setSplit] = useState<SplitAmounts>({});
  const [customer, setCustomer] = useState<TillCustomer | null>(null);
  const [cardToCardLabel, setCardToCardLabel] = useState("");
  const [allowZeroPriceSale, setAllowZeroPriceSale] = useState(false);

  useEffect(() => {
    adminFetch(apiUrl("/admin/counter/settings"))
      .then((r) => (r.ok ? r.json() : null))
      .then((s: { card_to_card_label?: string | null; allow_zero_price_sale?: boolean } | null) => {
        setCardToCardLabel(s?.card_to_card_label ?? "");
        setAllowZeroPriceSale(s?.allow_zero_price_sale === true);
      })
      .catch(() => {});
  }, []);

  const { legs, problem } = buildPayments(choice, total, split, customer !== null);
  const debtAmount = choice === "debt" ? total : choice === "split" ? (toCents(split.debt) ?? 0) / 100 : 0;
  return {
    choice, setChoice, split, setSplit, customer, setCustomer, cardToCardLabel, allowZeroPriceSale,
    legs, problem, debtAmount, needsCustomer: usesDebt(choice, split),
    reset: () => {
      setChoice("cash");
      setSplit({});
      setCustomer(null);
    },
  };
}

export type TillPayment = ReturnType<typeof useTillPayment>;
