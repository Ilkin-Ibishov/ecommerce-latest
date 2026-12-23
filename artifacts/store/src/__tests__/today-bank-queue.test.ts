import { describe, it, expect } from "vitest";
import { EMPTY_KPIS } from "@/components/admin/dashboard/dashboard-summary";
import { buildQueue } from "@/pages/admin/dashboard/queue-items";
import azShell from "@/lib/i18n/messages/az/admin/shell";
import azMoney from "@/lib/i18n/messages/az/admin/money";

const dict: Record<string, string> = {};
for (const [k, v] of Object.entries(azShell.Shell)) dict[`Admin.Shell.${k}`] = v;
for (const [k, v] of Object.entries(azMoney.Money)) dict[`Admin.Money.${k}`] = v;
const t = (key: string) => dict[key] ?? key;

describe("Today (Bu gün) bank queue items (#407 PR 3)", () => {
  it("shows owner missing-rate items for POS terminal and installment plan linking to Settings → Bank", () => {
    const items = buildQueue(t, EMPTY_KPIS, [], null, [], 0, {
      isOwner: true,
      channelsMissingRate: [
        { id: "p-1", kind: "pos", label: "ABB terminal", bank_name: "ABB", term_months: null },
        { id: "i-1", kind: "installment", label: "BirKart", bank_name: "Kapital Bank", term_months: 6 },
      ],
      todayBank: null,
    });
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      id: "missing-bank-rate-p-1",
      tone: "warn",
      title: "Komissiya faizi yazılmayıb: ABB terminal",
      href: "/admin/settings?tab=bank",
      actionKey: "Admin.Shell.todaySetRate",
    });
    expect(items[1]).toMatchObject({
      id: "missing-bank-rate-i-1",
      tone: "warn",
      title: "Komissiya faizi yazılmayıb: BirKart (6 ay)",
      href: "/admin/settings?tab=bank",
    });
  });

  it("hides missing-rate setup items and today bank summary from non-owners (BR-13 / BR-19)", () => {
    const items = buildQueue(t, EMPTY_KPIS, [], null, [], 0, {
      isOwner: false,
      channelsMissingRate: [
        { id: "p-1", kind: "pos", label: "ABB terminal", bank_name: "ABB", term_months: null },
      ],
      todayBank: {
        day: "2026-12-22", card_gross: 100, known_commission: 2, estimated_commission: 2,
        expected_net: 98, card_to_card: 0, total_expected: 98, has_missing_rate: false, by_channel: [],
      },
    });
    expect(items).toEqual([]);
  });

  it("shows today's expected bank amount clearly with card gross minus estimated commission", () => {
    const items = buildQueue(t, EMPTY_KPIS, [], null, [], 0, {
      isOwner: true,
      channelsMissingRate: [],
      todayBank: {
        day: "2026-12-22",
        card_gross: 200,
        known_commission: 4.2,
        estimated_commission: 4.2,
        expected_net: 195.8,
        card_to_card: 0,
        total_expected: 195.8,
        has_missing_rate: false,
        by_channel: [],
      },
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: "today-bank-expected",
      tone: "calm",
      title: "Bugün banka gözlənilən məbləğ",
      amount: "195.80 AZN",
      meta: "Kart/taksit 200.00 AZN − 4.20 AZN təxmini komissiya",
      href: "/admin/money",
      actionKey: "Admin.Shell.todayLook",
    });
  });

  it("includes card-to-card transfers in total expected bank amount", () => {
    const items = buildQueue(t, EMPTY_KPIS, [], null, [], 0, {
      isOwner: true,
      channelsMissingRate: [],
      todayBank: {
        day: "2026-12-22",
        card_gross: 100,
        known_commission: 2,
        estimated_commission: 2,
        expected_net: 98,
        card_to_card: 50,
        total_expected: 148,
        has_missing_rate: false,
        by_channel: [],
      },
    });
    expect(items[0]).toMatchObject({
      tone: "calm",
      amount: "148.00 AZN",
      meta: "Kart/taksit 100.00 AZN − 2.00 AZN komissiya · Kartdan karta 50.00 AZN",
    });
  });

  it("warns without fabricating 0% commission when today includes a no-rate channel", () => {
    const items = buildQueue(t, EMPTY_KPIS, [], null, [], 0, {
      isOwner: true,
      channelsMissingRate: [],
      todayBank: {
        day: "2026-12-22",
        card_gross: 120,
        known_commission: 0,
        estimated_commission: null,
        expected_net: null,
        card_to_card: 0,
        total_expected: null,
        has_missing_rate: true,
        by_channel: [],
      },
    });
    expect(items[0]).toMatchObject({
      tone: "warn",
      amount: "120.00 AZN",
      meta: "Kart/taksit 120.00 AZN · komissiya faizi yazılmayıb",
    });
  });

  it("shows card-to-card transfer only when no terminal sales exist, and omits item when bank total is zero", () => {
    const c2c = buildQueue(t, EMPTY_KPIS, [], null, [], 0, {
      isOwner: true,
      channelsMissingRate: [],
      todayBank: {
        day: "2026-12-22",
        card_gross: 0,
        known_commission: 0,
        estimated_commission: 0,
        expected_net: 0,
        card_to_card: 75,
        total_expected: 75,
        has_missing_rate: false,
        by_channel: [],
      },
    });
    expect(c2c[0]).toMatchObject({
      tone: "calm",
      amount: "75.00 AZN",
      meta: "Kartdan karta · komissiyasız",
    });

    const empty = buildQueue(t, EMPTY_KPIS, [], null, [], 0, {
      isOwner: true,
      channelsMissingRate: [],
      todayBank: {
        day: "2026-12-22",
        card_gross: 0,
        known_commission: 0,
        estimated_commission: 0,
        expected_net: 0,
        card_to_card: 0,
        total_expected: 0,
        has_missing_rate: false,
        by_channel: [],
      },
    });
    expect(empty).toEqual([]);
  });

  it("handles refunds exceeding sales, offsetting refunds, and negative transfers accurately", () => {
    const mk = (o: Partial<import("@/components/admin/money/money-api").TodayBankSummary>) =>
      buildQueue(t, EMPTY_KPIS, [], null, [], 0, {
        isOwner: true,
        channelsMissingRate: [],
        todayBank: {
          day: "2026-12-22", card_gross: 0, known_commission: 0, estimated_commission: 0,
          expected_net: 0, card_to_card: 0, total_expected: 0, has_missing_rate: false, by_channel: [], ...o,
        },
      })[0];

    expect(mk({ card_gross: -50, known_commission: -1, estimated_commission: -1, expected_net: -49, card_to_card: 60, total_expected: 11 })).toMatchObject({
      tone: "calm", amount: "11.00 AZN", meta: "Kart/taksit -50.00 AZN + 1.00 AZN komissiya · Kartdan karta 60.00 AZN",
    });
    expect(mk({ card_gross: 0, known_commission: 2, estimated_commission: 2, expected_net: -2, card_to_card: 50, total_expected: 48 })).toMatchObject({
      tone: "calm", amount: "48.00 AZN", meta: "Kart/taksit 0.00 AZN − 2.00 AZN komissiya · Kartdan karta 50.00 AZN",
    });
    expect(mk({ card_gross: 0, estimated_commission: null, expected_net: null, card_to_card: 50, total_expected: null, has_missing_rate: true })).toMatchObject({
      tone: "warn", amount: "50.00 AZN", meta: "Kart/taksit 0.00 AZN · Kartdan karta 50.00 AZN · komissiya faizi yazılmayıb",
    });
    expect(mk({ card_gross: -50, known_commission: -1, estimated_commission: -1, expected_net: -49, card_to_card: 0, total_expected: -49 })).toMatchObject({
      tone: "calm", amount: "-49.00 AZN",
    });
    expect(mk({ card_gross: 100, known_commission: 2, estimated_commission: 2, expected_net: 98, card_to_card: -100, total_expected: -2 })).toMatchObject({
      tone: "calm", amount: "-2.00 AZN", meta: "Kart/taksit 100.00 AZN − 2.00 AZN komissiya · Kartdan karta -100.00 AZN",
    });
  });
});
