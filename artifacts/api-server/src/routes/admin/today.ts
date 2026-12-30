import { Router, type IRouter, type Request, type Response } from "express";
import { addCalendarDays, bakuTodayIso } from "@workspace/common";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { bakuDayEnd, bakuDayStart } from "../../lib/baku-day";
import { reportRequestError } from "../../lib/observability";
import { storeIdOf } from "../../lib/store-scope";
import { readAsSessionUser } from "../../lib/session-rpc";
import { loadTodayView } from "../../lib/dashboard-today";
import { loadSignalsSummary } from "../../lib/inventory/signals-summary";
import { loadCourierHeld } from "../../lib/courier-held";
import { loadOpenDebts } from "../../lib/counter-debts";
import { loadOnboarding } from "../../lib/onboarding-checklist";
import { AGED_HOLD_DEFAULT_HOURS, fetchAgedOrderHolds } from "../../services/order-aged-holds";

// GET /admin/today (docs/archive/design-notes/admin-today-one-request.md): the Today screen in one request, so the sign-in and
// the role are read once. Each section calls the function behind its own route. A section the caller may not read is
// null; one that failed is null and named in `errors`.
const router: IRouter = Router();

type Loader = (() => Promise<unknown>) | null;

function unwrap<T>({ data, error }: { data: T; error: unknown }): T {
  if (error) throw error;
  return data;
}

function loaders(req: Request) {
  const admin = req.admin!;
  const userId = req.user!.id;
  const when = (allowed: boolean, load: () => Promise<unknown>): Loader => (allowed ? load : null);
  const money = can(req, "money.view");
  const counter = can(req, "counter.view");
  // Baku dates: today, the day before, and the current month so far (the store's "thisMonth").
  const today = bakuTodayIso();
  const yesterday = addCalendarDays(today, -1);
  const monthStart = `${today.slice(0, 8)}01`;
  const summaryOf = async (day: string) =>
    unwrap(await readAsSessionUser(admin, userId, "money_summary", { p_from: day, p_to: day }));

  return {
    summary: when(money, async () => unwrap(await loadTodayView(admin, bakuDayStart(monthStart), bakuDayEnd(today)))),
    signals: when(can(req, "stock.view"), async () => {
      const result = await loadSignalsSummary(req, can(req, "stock.adjust"));
      if (result.parseError) throw result.parseError;
      return unwrap(result);
    }),
    agedHolds: when(can(req, "orders.view"), async () => {
      const result = await fetchAgedOrderHolds(admin, { hours: AGED_HOLD_DEFAULT_HOURS, limit: 1, offset: 0, countOnly: true });
      if (!result.ok) throw result.error;
      return result.data;
    }),
    sales: when(money, async () => {
      const [todays, yesterdays] = await Promise.all([summaryOf(today), summaryOf(yesterday)]);
      return { today: todays, yesterday: yesterdays };
    }),
    "moneyPlaces.cashBox": when(counter, async () => unwrap(await readAsSessionUser(admin, userId, "cash_box_state"))),
    "moneyPlaces.bank": when(money, async () => unwrap(await readAsSessionUser(admin, userId, "bank_state"))),
    "moneyPlaces.couriers": when(counter, async () => unwrap(await loadCourierHeld(admin, userId))),
    "moneyPlaces.debts": when(counter, async () => unwrap(await loadOpenDebts(admin))),
    onboarding: when(req.userRole === "admin", () => loadOnboarding(admin, storeIdOf(req))),
  };
}

router.get("/admin/today", requireTeam, guard("GET /admin/today"), async (req: Request, res: Response): Promise<void> => {
  const sections = loaders(req);
  const names = Object.keys(sections) as (keyof typeof sections)[];
  const results = await Promise.allSettled(names.map((name) => sections[name]?.() ?? Promise.resolve(null)));
  const values: Partial<Record<keyof typeof sections, unknown>> = {};
  const errors: string[] = [];
  results.forEach((result, i) => {
    const section = names[i];
    if (result.status === "fulfilled") {
      values[section] = result.value;
      return;
    }
    values[section] = null;
    errors.push(section);
    req.log.error({ err: result.reason, section }, "Failed to load a Today section");
    reportRequestError(req, result.reason, "Failed to load a Today section");
  });

  res.json({
    summary: values.summary,
    signals: values.signals,
    agedHolds: values.agedHolds,
    sales: values.sales,
    moneyPlaces: {
      cashBox: values["moneyPlaces.cashBox"],
      bank: values["moneyPlaces.bank"],
      couriers: values["moneyPlaces.couriers"],
      debts: values["moneyPlaces.debts"],
    },
    onboarding: values.onboarding,
    errors,
  });
});

export default router;
