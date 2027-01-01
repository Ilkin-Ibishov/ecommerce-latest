import type { Request, Response, Router } from "express";
import { ListCustomerReturnsQueryParams } from "@workspace/api-zod";
import { requireTeam, guard, can } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";
import { countedRange, parsePaginationQuery } from "../../lib/pagination";
import { param, UUID_RE } from "../../lib/param";
import { returnSearchFilter } from "../../lib/return-search";
import { withLineTitles, withOrderNumber } from "../../lib/return-view";

// S11 returns, reading them: the list (#354 paging and search) and one return. Without refunds.approve a caller sees
// only the returns they recorded (rules §1, #538 §4.3).
/** Registers GET /admin/returns and GET /admin/returns/:id. */
export function registerReturnListRoutes(router: Router): void {
  router.get("/admin/returns", requireTeam, guard("GET /admin/returns"), async (req: Request, res: Response): Promise<void> => {
    const paging = parsePaginationQuery(req.query);
    if (!paging.ok) {
      res.status(400).json({ error: paging.error });
      return;
    }
    const statusParsed = ListCustomerReturnsQueryParams.shape.status.safeParse(req.query.status);
    if (!statusParsed.success) {
      res.status(400).json({ error: "invalid_input" });
      return;
    }
    const { limit, offset, q } = paging.data;
    const admin = req.admin!;

    let searchFilter: string | null = null;
    if (q) {
      const resolved = await returnSearchFilter(admin, q);
      if (!resolved.ok) {
        sendDbError(req, res, resolved.error, { logMessage: "Failed to search returns" });
        return;
      }
      if (!resolved.filter) {
        res.json({ items: [], total: 0 });
        return;
      }
      searchFilter = resolved.filter;
    }

    let query = admin
      .from("customer_returns")
      .select("*, counter_sales!customer_returns_sale_id_fkey(sale_number), orders!customer_returns_order_id_fkey(order_number)", { count: "exact" });
    if (statusParsed.data) query = query.eq("status", statusParsed.data);
    // Without refunds.approve a caller sees the returns they recorded (rules §1, #538 §4.3).
    if (!can(req, "refunds.approve")) query = query.eq("created_by", req.user!.id);
    if (searchFilter) query = query.or(searchFilter);

    const ordered = query.order("created_at", { ascending: false }).order("id", { ascending: false });
    // #909: a stale ?page= past the last return answers an empty page with the total, not a 500.
    const { data, count, error } = await countedRange((from, to) => ordered.range(from, to), offset, limit);
    if (error) {
      sendDbError(req, res, error, { logMessage: "Failed to list returns" });
      return;
    }
    const items = data.map(({ counter_sales: sale, orders: order, ...r }) => ({
      ...r,
      sale_number: (sale as { sale_number: number } | null)?.sale_number ?? null,
      // #715: the order's running number, shown as "#1001".
      order_number: (order as { order_number: number } | null)?.order_number ?? null,
    }));
    res.json({ items, total: count });
  });

  router.get("/admin/returns/:id", requireTeam, guard("GET /admin/returns/:id"), async (req: Request, res: Response): Promise<void> => {
    const id = param(req, "id");
    if (!UUID_RE.test(id)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const { data, error } = await req.admin!.rpc("customer_return_json", { p_id: id });
    if (error) {
      sendDbError(req, res, error, { logMessage: "Failed to load a return" });
      return;
    }
    const ret = data as Record<string, unknown> | null;
    if (!ret || (!can(req, "refunds.approve") && ret.created_by !== req.user!.id)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    // #349: a waiting till return shows what a new sale must take for it to post as an exchange.
    if (ret.status === "needs_owner" && ret.source === "counter_sale") {
      const needs = await req.admin!.rpc("exchange_needs", { p_return: id });
      if (needs.error) {
        sendDbError(req, res, needs.error, { logMessage: "Failed to load what an exchange needs" });
        return;
      }
      ret.exchange_needs = needs.data;
    }
    res.json(await withLineTitles(req, await withOrderNumber(req, ret)));
  });
}
