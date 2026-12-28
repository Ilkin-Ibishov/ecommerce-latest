import type { Request, Response } from "express";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { runAuditedRpc } from "../../lib/audit";
import { isStErrorCode, sendDbError } from "../../lib/db-error";
import { router, reverseReceiptSchema, paramId, pickProductTitle, variantOptionValues } from "./receipts-shared";

interface ReversalShortItem {
  variant_id: string;
  title: string;
  needed: number;
  available: number;
}

const SHORT_ITEM_RE =
  /^([0-9a-f-]{36})\s+\(SKU:\s*([^)]*)\):\s*(-?\d+(?:\.\d+)?)\s+on hand,\s*(-?\d+(?:\.\d+)?)\s+held,\s*(-?\d+(?:\.\d+)?)\s+received$/i;

function parseSt008ShortItems(err: unknown): Array<{ variant_id: string; sku: string | null; needed: number; available: number }> {
  const message = err && typeof err === "object" && typeof (err as { message?: unknown }).message === "string"
    ? (err as { message: string }).message
    : "";
  const marker = "short items: ";
  const idx = message.indexOf(marker);
  if (idx === -1) return [];
  return message
    .slice(idx + marker.length)
    .split("; ")
    .flatMap((part) => {
      const m = SHORT_ITEM_RE.exec(part.trim());
      if (!m) return [];
      const onHand = Number(m[3]);
      const held = Number(m[4]);
      const received = Number(m[5]);
      return [{
        variant_id: m[1]!,
        sku: m[2] === "N/A" ? null : m[2]!,
        needed: received,
        available: Math.max(onHand - held, 0),
      }];
    });
}

async function resolveReversalShortItems(admin: NonNullable<Request["admin"]>, err: unknown): Promise<ReversalShortItem[]> {
  const parsed = parseSt008ShortItems(err);
  if (parsed.length === 0) return [];
  const { data: variants } = await admin
    .from("product_variants")
    .select("id, sku, products (product_translations (lang_code, title)), variant_option_values (product_option_values (value, product_option_types (id, sort_order)))")
    .in("id", parsed.map((p) => p.variant_id));

  const byId = new Map<string, NonNullable<typeof variants>[number]>();
  for (const v of variants ?? []) byId.set(v.id, v);

  return parsed.map((item) => {
    const pv = byId.get(item.variant_id);
    const sku = pv?.sku ?? item.sku;
    const baseTitle = pv
      ? pickProductTitle(pv.products?.product_translations, sku)
      : (sku ?? item.variant_id);
    const opts = pv ? variantOptionValues(pv.variant_option_values) : [];
    const fullName = opts.length > 0 ? `${baseTitle} · ${opts.join(" · ")}` : baseTitle;
    const title = sku && fullName !== sku ? `${fullName} (${sku})` : fullName;
    return { variant_id: item.variant_id, title, needed: item.needed, available: item.available };
  });
}

// ─── 6. Post Goods Receipt (Owner or seller) ──────────────────────────────────
// A seller enters and confirms a receipt; cancelling one stays owner only (rules §1).
router.post("/admin/receipts/:id/post", requireTeam, guard("POST /admin/receipts/:id/post"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const id = paramId(req.params.id);

  // #656 part 2: the receipt posts and its audit line is written in one transaction (run_audited).
  const { data: receipt } = await admin.from("goods_receipts").select("receipt_number").eq("id", id).maybeSingle();
  const { error } = await runAuditedRpc(req, "post_goods_receipt", { p_receipt_id: id, p_actor_id: user.id }, {
    action: "post_goods_receipt",
    entityType: "goods_receipt",
    entityId: id,
    details: receipt ? { receipt_number: receipt.receipt_number } : {},
  });

  if (error) {
    if (isStErrorCode(error, "ST008")) {
      const items = await resolveReversalShortItems(admin, error);
      res.status(409).json({
        error: "insufficient_stock",
        code: "ST008",
        ...(items.length > 0 ? { items } : {}),
      });
      return;
    }
    sendDbError(req, res, error);
    return;
  }
  res.json({ success: true });
});

// ─── 7. Reverse Goods Receipt (Admin Only) ──────────────────────────────────
router.post("/admin/receipts/:id/reverse", requireTeam, guard("POST /admin/receipts/:id/reverse"), async (req: Request, res: Response): Promise<void> => {
  const admin = req.admin!;
  const user = req.user!;
  const id = paramId(req.params.id);
  const parsed = reverseReceiptSchema.safeParse(req.body ?? {});
  const reason = parsed.success && parsed.data.reason?.trim()
    ? parsed.data.reason.trim()
    : "Clerical error correction";

  const { error } = await runAuditedRpc(req, "reverse_goods_receipt", { p_receipt_id: id, p_actor_id: user.id, p_reason: reason }, {
    action: "reverse_goods_receipt",
    entityType: "goods_receipt",
    entityId: id,
    details: { reason },
  });

  if (error) {
    if (isStErrorCode(error, "ST008")) {
      const items = await resolveReversalShortItems(admin, error);
      res.status(409).json({
        error: "insufficient_stock",
        code: "ST008",
        ...(items.length > 0 ? { items } : {}),
      });
      return;
    }
    sendDbError(req, res, error);
    return;
  }
  res.json({ success: true });
});
