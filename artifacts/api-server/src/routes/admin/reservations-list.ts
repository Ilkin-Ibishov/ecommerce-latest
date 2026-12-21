import type { Request, Response } from "express";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";
import { escapeIlike, parsePaginationQuery, quotePostgrestValue } from "../../lib/pagination";
import { router, mapReservationRow, type RawReservationRow } from "./reservations-shared";

router.get("/admin/reservations", requireTeam, guard("GET /admin/reservations"), async (req: Request, res: Response): Promise<void> => {
  const parsed = parsePaginationQuery(req.query);
  if (!parsed.ok) {
    res.status(400).json({ error: parsed.error });
    return;
  }
  const { limit, offset, q } = parsed.data;
  const admin = req.admin!;
  const { status, search, variant_id } = req.query;
  const searchTerm = q || (typeof search === "string" ? search.trim() : "");

  let query = admin
    .from("reservations_view")
    .select(
      `
      *,
      product_variants (
        id,
        sku,
        products (
          id,
          product_translations (
            lang_code,
            title
          )
        )
      )
    `,
      { count: "exact" },
    )
    // S4: an order's holds belong to the order; the holds list shows the shop's own holds only.
    .neq("hold_type", "order_hold");

  if (typeof variant_id === "string" && variant_id) {
    query = query.eq("variant_id", variant_id);
  }
  if (typeof status === "string" && status) {
    query = query.eq("effective_status", status);
  }
  if (searchTerm) {
    const term = quotePostgrestValue(`%${escapeIlike(searchTerm)}%`);
    query = query.or(
      `reservation_number.ilike.${term},customer_name.ilike.${term},customer_phone.ilike.${term}`,
    );
  }

  const { data: reservations, count, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit - 1);
  if (error) {
    sendDbError(req, res, error);
    return;
  }

  const items = ((reservations ?? []) as unknown as RawReservationRow[]).map(mapReservationRow);
  res.json({ items, total: count ?? 0 });
  return;
});
