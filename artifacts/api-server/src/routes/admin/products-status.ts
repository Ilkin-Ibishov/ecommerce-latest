import { productsRouter as router } from "./products-router";
import { z } from "zod";
import { BulkSetProductStatusBody } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { validate } from "../../middlewares/validate";
import { writeAudit } from "../../lib/audit";
import { extractDbErrorCode, mapDbError, sendDbError } from "../../lib/db-error";

// #658: hide, archive or restore products (one or many). The database checks each change (trg_products_zz_status:
// a part of a gift box on sale, a box with an open batch, the plan limit on restore), so a product that cannot
// change is reported in `failed` and the others still change. Registered with the other literal /admin/products/bulk*
// paths, before the /:id routes.

export type ProductStatus = "active" | "hidden" | "archived";

const STATUS_ACTION: Record<ProductStatus, string> = {
  hidden: "hide_product",
  archived: "archive_product",
  active: "restore_product",
};

const BulkStatusSchema = BulkSetProductStatusBody.extend({
  ids: z.array(z.string().min(1)).min(1).max(200),
});

type Before = { id: string; status: string; product_translations: Array<{ lang_code: string; title: string }> | null };

function titleOf(row: Before): string | null {
  const t = row.product_translations ?? [];
  return t.find((x) => x.lang_code === "az")?.title ?? t[0]?.title ?? null;
}

router.patch("/admin/products/bulk-status", requireTeam, guard("PATCH /admin/products/bulk-status"), validate(BulkStatusSchema), async (req, res): Promise<void> => {
  const ctx = { admin: req.admin!, user: req.user! };
  const { ids, status } = req.validatedBody as z.infer<typeof BulkStatusSchema>;
  const uniqueIds = [...new Set(ids)];

  const { data: rows, error: readErr } = await ctx.admin
    .from("products")
    .select("id, status, product_translations(lang_code, title)")
    .in("id", uniqueIds);
  if (readErr) {
    sendDbError(req, res, readErr);
    return;
  }
  const before = new Map(((rows ?? []) as unknown as Before[]).map((r) => [r.id, r]));

  const updated: string[] = [];
  const failed: Array<{ id: string; error: string; detail: string | null }> = [];

  for (const id of uniqueIds) {
    const row = before.get(id);
    if (!row) {
      failed.push({ id, error: "not_found", detail: null });
      continue;
    }
    if (row.status === status) {
      updated.push(id);
      continue;
    }
    const { error } = await ctx.admin.from("products").update({ status }).eq("id", id);
    if (error) {
      const code = extractDbErrorCode(error);
      const mapped = mapDbError(error);
      if (mapped.isInternal) {
        req.log?.error?.({ err: error, product_id: id }, "product status change failed");
      }
      // ST217 names the gift boxes the product is a part of.
      const detail = code === "ST217" && typeof (error as { details?: unknown }).details === "string"
        ? (error as { details: string }).details
        : null;
      failed.push({ id, error: String(mapped.body.error ?? "conflict"), detail });
      continue;
    }
    updated.push(id);
    writeAudit({
      admin: ctx.admin,
      req,
      actorId: ctx.user.id,
      action: STATUS_ACTION[status],
      entityType: "product",
      entityId: id,
      details: { label: titleOf(row), changes: { status: [row.status, status] } },
    });
  }

  if (failed.length === 0) {
    res.json({ success: true, count: updated.length, updated, failed: [] });
    return;
  }
  if (updated.length === 0) {
    const allNotFound = failed.every((f) => f.error === "not_found");
    res.status(allNotFound ? 404 : 409).json({ success: false, error: failed[0]!.error, count: 0, updated: [], failed });
    return;
  }
  res.status(207).json({ success: false, error: failed[0]!.error, count: updated.length, updated, failed });
});
