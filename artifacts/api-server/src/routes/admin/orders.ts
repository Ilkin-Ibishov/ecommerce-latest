import { Router } from "express";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";
import { parsePaginationQuery, parsePositiveIntParam } from "../../lib/pagination";
import { AGED_HOLD_DEFAULT_HOURS, fetchAgedOrderHolds } from "../../services/order-aged-holds";
import { registerOrdersExportRoutes, csvCell, buildOrdersCsv } from "./orders-export";
import { registerOrderStatusRoutes } from "./orders-status";
import { registerOrderNotesRoutes } from "./orders-notes";

export { csvCell, buildOrdersCsv };

// The admin orders router. Each flow lives in its own orders-*.ts module and registers on this router here, in this
// order (#914): the literal /admin/orders/* paths before the /:id routes they could be shadowed by.
const router = Router();

// Registered first so /admin/orders/export matches before any /:id route.
registerOrdersExportRoutes(router);

// GET /admin/orders/aged-holds — read-time list of pending/phone_verified orders holding stock past N hours (#440)
router.get("/admin/orders/aged-holds", requireTeam, guard("GET /admin/orders/aged-holds"), async (req, res): Promise<void> => {
  const parsed = parsePaginationQuery(req.query);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const hours = parsePositiveIntParam(req.query.hours, AGED_HOLD_DEFAULT_HOURS, "hours", { max: 8760 });
  if (!hours.ok) {
    res.status(400).json({ error: hours.error });
    return;
  }
  const rawCountOnly = req.query.count_only;
  let countOnly = false;
  if (rawCountOnly !== undefined && rawCountOnly !== "") {
    if (rawCountOnly === "true" || rawCountOnly === "1") countOnly = true;
    else if (rawCountOnly === "false" || rawCountOnly === "0") countOnly = false;
    else {
      res.status(400).json({ error: "count_only must be a boolean" });
      return;
    }
  }

  const result = await fetchAgedOrderHolds(req.admin!, {
    hours: hours.value,
    limit: parsed.data.limit,
    offset: parsed.data.offset,
    countOnly,
  });
  if (!result.ok) {
    sendDbError(req, res, result.error, { logMessage: result.stage });
    return;
  }
  res.json(result.data);
  return;
});

registerOrderStatusRoutes(router);
registerOrderNotesRoutes(router);

export default router;
