import type { TranslationKey } from "@/lib/i18n/messages";
import { formatAzn } from "@/lib/format-money";
import { formatDate } from "@/lib/format-date";
import { debtDays, isOverLimit } from "../counter/till-customers";
import type { MoneyPlaces } from "./money-places";

// "Sizdən gözləyir" (Pul v2, docs/design-notes/pul-v2.md): what in the owner's money needs a look today. It shows only
// when a rule is broken, at most three cards, most urgent first, so a quiet day shows nothing. The limits are fixed
// for now (owner, 24.12.2026: the till open over a day, a courier holding cash over two days, the bank unchecked a week).
export const ATTENTION_LIMITS = { tillOpenDays: 1, courierDays: 2, bankCheckDays: 7 } as const;
export const ATTENTION_MAX = 3;

export interface AttentionItem {
  key: string;
  tone: "warning" | "danger";
  title: string;
  meta: string;
  action: string;
  href: string;
}

type T = (key: TranslationKey) => string;
const DAY = 86_400_000;
const daysSince = (iso: string | null | undefined, now: number): number | null => {
  if (!iso) return null;
  const at = Date.parse(iso);
  return Number.isFinite(at) ? Math.max(0, Math.floor((now - at) / DAY)) : null;
};
const fill = (text: string, values: Record<string, string | number>) =>
  Object.entries(values).reduce((s, [k, v]) => s.split(`{${k}}`).join(String(v)), text);

export function buildAttention(t: T, places: MoneyPlaces, opts: { linesWithoutCost?: number; now?: number } = {}): AttentionItem[] {
  const now = opts.now ?? Date.now();
  const items: AttentionItem[] = [];

  const { box, bank, couriers, debts } = places;
  const tillDays = box?.started ? daysSince(box.since, now) : null;
  if (tillDays !== null && tillDays >= ATTENTION_LIMITS.tillOpenDays) {
    items.push({
      key: "till", tone: "warning", href: "/admin/cash", action: t("Admin.MoneyV2.attnTillAction"),
      title: fill(t("Admin.MoneyV2.attnTillTitle"), { n: tillDays }),
      meta: fill(t("Admin.MoneyV2.attnTillMeta"), { date: formatDate(box!.since) }),
    });
  }

  for (const c of couriers?.items ?? []) {
    const days = daysSince(c.oldest, now);
    if (days === null || days < ATTENTION_LIMITS.courierDays) continue;
    items.push({
      key: `courier-${c.courier_id}`, tone: "warning", href: `/admin/cash/courier?courier=${c.courier_id}`, action: t("Admin.MoneyV2.attnCourierAction"),
      title: fill(t("Admin.MoneyV2.attnCourierTitle"), { name: c.full_name, amount: formatAzn(c.total) }),
      meta: fill(t("Admin.MoneyV2.attnCourierMeta"), { n: c.orders, d: days }),
    });
  }

  const over = (debts?.items ?? []).filter(isOverLimit).sort((a, b) => (b.balance - b.effective_limit) - (a.balance - a.effective_limit));
  for (const c of over) {
    items.push({
      key: `debt-${c.customer_id}`, tone: "danger", href: `/admin/counter/customers/${c.customer_id}`,
      action: t("Admin.MoneyV2.attnDebtAction"),
      title: fill(t("Admin.MoneyV2.attnDebtTitle"), { name: c.name, amount: formatAzn(c.balance - c.effective_limit) }),
      meta: fill(t("Admin.MoneyV2.attnDebtMeta"), {
        balance: formatAzn(c.balance), limit: formatAzn(c.effective_limit), d: debtDays(c.owed_since, now) ?? 0,
      }),
    });
  }

  const bankDays = bank?.started ? daysSince(bank.last_check_at, now) : null;
  if (bankDays !== null && bankDays >= ATTENTION_LIMITS.bankCheckDays) {
    items.push({
      key: "bank", tone: "warning", href: "/admin/money#bank", action: t("Admin.MoneyV2.attnBankAction"),
      title: fill(t("Admin.MoneyV2.attnBankTitle"), { n: bankDays }),
      meta: fill(t("Admin.MoneyV2.attnBankMeta"), { date: formatDate(bank!.last_check_at) }),
    });
  }

  const noCost = opts.linesWithoutCost ?? 0;
  if (noCost > 0) {
    items.push({
      key: "cost", tone: "warning", href: "/admin/margins", action: t("Admin.MoneyV2.attnCostAction"),
      title: fill(t("Admin.MoneyV2.attnCostTitle"), { n: noCost }), meta: t("Admin.MoneyV2.attnCostMeta"),
    });
  }
  return items.slice(0, ATTENTION_MAX);
}
