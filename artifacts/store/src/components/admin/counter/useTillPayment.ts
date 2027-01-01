import { useState } from "react";
import { useAdminQuery } from "@/lib/hooks/useAdminQuery";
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
  const { query } = useAdminQuery<{ card_to_card_label?: string | null; allow_zero_price_sale?: boolean; discount_limit_pct?: number } | null>({
    queryKey: ["admin", "till-settings"],
    queryFn: async () => {
      const r = await adminFetch(apiUrl("/admin/counter/settings"));
      if (!r.ok) throw new Error(`till settings ${r.status}`);
      return r.json();
    },
  });
  const cardToCardLabel = query.data?.card_to_card_label ?? "";
  const allowZeroPriceSale = query.data?.allow_zero_price_sale === true;

  // Null until the settings are read, or when they cannot be: the till then gives no limit warning.
  const limit = query.data?.discount_limit_pct;
  const discountLimitPct = limit === undefined || limit === null ? null : Number(limit);

  const { legs, problem } = buildPayments(choice, total, split, customer !== null);
  const debtAmount = choice === "debt" ? total : choice === "split" ? (toCents(split.debt) ?? 0) / 100 : 0;
  return {
    choice, setChoice, split, setSplit, customer, setCustomer, cardToCardLabel, allowZeroPriceSale, discountLimitPct,
    legs, problem, debtAmount, needsCustomer: usesDebt(choice, split),
    restore: (was: { choice: PaymentChoice; split: SplitAmounts; customer: TillCustomer | null }) => {
      setChoice(was.choice);
      setSplit(was.split);
      setCustomer(was.customer);
    },
    reset: () => {
      setChoice("cash");
      setSplit({});
      setCustomer(null);
    },
  };
}

export type TillPayment = ReturnType<typeof useTillPayment>;
