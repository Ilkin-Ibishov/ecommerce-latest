import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PLANS, PLAN_IDS, TRIAL_LIMITS, planPrice } from "../../src/lib/platform/plan-catalog";
import { CLAIM_GRACE_DAYS, lastOwnDomainEnd, planAt, planState, type PlanInvoiceRow } from "../../src/lib/platform/plan-state";

// S15 plan state (design note s15-plans-and-trial §3). Pure: no database.
const NOW = new Date("2027-03-15T12:00:00Z");
const day = (n: number) => new Date(NOW.getTime() + n * 86_400_000).toISOString();

let seq = 0;
function inv(p: Partial<PlanInvoiceRow>): PlanInvoiceRow {
  seq += 1;
  return {
    id: `i${seq}`,
    plan: "start",
    billing_interval: "monthly",
    amount: 19,
    status: "open",
    claimed_at: null,
    decided_at: null,
    period_start: null,
    period_end: null,
    created_at: day(-40 + seq),
    ...p,
  };
}
const paid = (plan: string, from: number, to: number, decided = from) =>
  inv({ plan, status: "paid", period_start: day(from), period_end: day(to), decided_at: day(decided) });

describe("plan catalog", () => {
  it("matches the plans on the landing page", () => {
    const cfg = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../../store/landing/platform-config.json"), "utf8")) as {
      trialDays: number;
      plans: Array<{ id: string; price: number; points: number; products: number; staff: number }>;
    };
    expect(cfg.plans.map((p) => p.id)).toEqual([...PLAN_IDS]);
    for (const p of cfg.plans) {
      const def = PLANS[p.id as keyof typeof PLANS];
      expect(def.monthly).toBe(p.price);
      expect(def.points).toBe(p.points);
      expect(def.limits.staff).toBe(p.staff);
      // The landing writes 0 for "unlimited".
      expect(def.limits.products).toBe(p.products === 0 ? null : p.products);
    }
  });

  it("charges ten months for a year", () => {
    expect(planPrice("start", "yearly")).toBe(190);
    expect(planPrice("pro", "monthly")).toBe(99);
  });

  it("gives the trial the Biznes limits and the own domain only to Pro", () => {
    expect(TRIAL_LIMITS).toEqual(PLANS.business.limits);
    expect(PLAN_IDS.filter((id) => PLANS[id].ownDomain)).toEqual(["pro"]);
  });
});

describe("planState", () => {
  it("a store made before plans existed has no limits and is never paused", () => {
    const s = planState({ trial_ends_at: null }, [], NOW);
    expect(s.state).toBe("none");
    expect(s.limits).toBeNull();
    expect(s.own_domain.allowed).toBe(true);
  });

  it("an active trial has the trial limits and no own domain", () => {
    const s = planState({ trial_ends_at: day(3) }, [], NOW);
    expect(s).toMatchObject({ state: "trial", trial_days_left: 3, limits: TRIAL_LIMITS });
    expect(s.own_domain.allowed).toBe(false);
  });

  it("an ended trial with nothing paid pauses with trial_ended", () => {
    expect(planState({ trial_ends_at: day(-1) }, [], NOW)).toMatchObject({ state: "paused", pause_reason: "trial_ended" });
  });

  it("an \"I paid\" keeps the store open for the grace days, then pauses with payment_not_found", () => {
    const claimed = inv({ plan: "business", status: "claimed", claimed_at: day(-1) });
    expect(planState({ trial_ends_at: day(-2) }, [claimed], NOW)).toMatchObject({
      state: "awaiting_confirmation",
      limits: PLANS.business.limits,
    });
    const late = inv({ plan: "business", status: "claimed", claimed_at: day(-(CLAIM_GRACE_DAYS + 1)) });
    expect(planState({ trial_ends_at: day(-5) }, [late], NOW)).toMatchObject({ state: "paused", pause_reason: "payment_not_found" });
  });

  it("a rejected transfer pauses at once outside the trial", () => {
    const rejected = inv({ plan: "start", status: "rejected", decided_at: day(-1) });
    expect(planState({ trial_ends_at: day(-3) }, [rejected], NOW)).toMatchObject({ state: "paused", pause_reason: "payment_not_found" });
    expect(planState({ trial_ends_at: day(3) }, [rejected], NOW).state).toBe("trial");
  });

  it("a paid period sets the plan and its limits; when it ends the store pauses with plan_ended", () => {
    const rows = [paid("start", -10, 20)];
    expect(planState({ trial_ends_at: day(-20) }, rows, NOW)).toMatchObject({ state: "paid", plan: "start", limits: PLANS.start.limits });
    expect(planState({ trial_ends_at: day(-20) }, [paid("start", -40, -10)], NOW)).toMatchObject({
      state: "paused",
      pause_reason: "plan_ended",
      limits: PLANS.start.limits,
    });
  });

  it("the highest plan that covers now is in force", () => {
    const rows = [paid("start", -10, 20), paid("pro", -2, 28)];
    expect(planAt(rows, NOW.getTime())).toBe("pro");
  });

  it("after a move down from Pro the own domain works until the Pro period ends", () => {
    const rows = [paid("pro", -20, 10), paid("start", 10, 40)];
    const s = planState({ trial_ends_at: null }, rows, NOW);
    expect(s.plan).toBe("pro");
    expect(s.own_domain).toEqual({ allowed: true, until: day(10) });
    expect(planState({ trial_ends_at: null }, rows, new Date(day(11))).own_domain.allowed).toBe(false);
    expect(lastOwnDomainEnd(rows, NOW)).toBe(day(10));
  });

  it("back-to-back Pro periods give one unbroken own-domain run", () => {
    const rows = [paid("pro", -20, 10), paid("pro", 10, 40)];
    expect(planState({ trial_ends_at: null }, rows, NOW).own_domain.until).toBe(day(40));
  });

  it("shows the open invoice with no deadline until \"I paid\"", () => {
    const open = inv({ plan: "pro", billing_interval: "yearly", amount: 990, status: "open" });
    const s = planState({ trial_ends_at: day(5) }, [open], NOW);
    expect(s.pending_invoice).toMatchObject({ plan: "pro", billing_interval: "yearly", amount: 990, claim_deadline: null });
  });

  it("a store made before plans existed stays open while its first invoice waits, is claimed or is rejected (finding 1)", () => {
    const open = inv({ plan: "business", status: "open" });
    expect(planState({ trial_ends_at: null }, [open], NOW)).toMatchObject({ state: "none", limits: null });
    const rejected = inv({ plan: "business", status: "rejected", claimed_at: day(-1), decided_at: day(0) });
    expect(planState({ trial_ends_at: null }, [rejected], NOW)).toMatchObject({ state: "none", own_domain: { allowed: true } });
    const voided = inv({ plan: "pro", status: "void" });
    expect(planState({ trial_ends_at: null }, [voided], NOW).state).toBe("none");
  });

  it("a queued Pro period does not count for the own domain before it starts (finding 4)", () => {
    const rows = [paid("pro", -40, -10), paid("business", -10, 20), paid("pro", 20, 50)];
    expect(lastOwnDomainEnd(rows, NOW)).toBe(day(-10));
    expect(lastOwnDomainEnd(rows, new Date(day(21)))).toBe(day(50));
  });

  it("claiming again after a rejection gives no new grace (finding 5)", () => {
    const first = inv({ plan: "start", status: "rejected", claimed_at: day(-2), decided_at: day(-1) });
    const again = inv({ plan: "start", status: "claimed", claimed_at: day(0) });
    const s = planState({ trial_ends_at: day(-5) }, [first, again], NOW);
    expect(s.pending_invoice?.claim_deadline).toBe(day(1));
    expect(planState({ trial_ends_at: day(-5) }, [first, again], new Date(day(2))).state).toBe("paused");
  });

  it("a renewal claimed before the paid period ends keeps the grace after the end", () => {
    const rows = [paid("start", -20, 5, -20), inv({ plan: "start", status: "claimed", claimed_at: day(0) })];
    expect(planState({ trial_ends_at: null }, rows, new Date(day(6)))).toMatchObject({ state: "awaiting_confirmation" });
    expect(planState({ trial_ends_at: null }, rows, new Date(day(9))).state).toBe("paused");
  });
});
