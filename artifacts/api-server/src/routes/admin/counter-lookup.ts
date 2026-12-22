import { Router, type Request, type Response } from "express";
import { CounterLookupQueryParams } from "@workspace/api-zod";
import { requireTeam, guard } from "../../middlewares/requireTeam";
import { sendDbError } from "../../lib/db-error";

// Counter screen reads: one box for scanner, typed barcode and typed name (M3 spec §7), a tap on a favourite (#578),
// and the active bundles the screen needs to price a cart. No cost fields.
const router = Router();
const MAX_RESULTS = 20;

// LIKE wildcards in what the cashier typed must match literally.
const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

router.get("/admin/counter/lookup", requireTeam, guard("GET /admin/counter/lookup"), async (req: Request, res: Response): Promise<void> => {
  const parsed = CounterLookupQueryParams.safeParse(req.query);
  // Exactly one of the two.
  if (!parsed.success || (parsed.data.q === undefined) === (parsed.data.product_id === undefined)) {
    res.status(400).json({ error: "q or product_id is required" });
    return;
  }
  const admin = req.admin!;
  const productId = parsed.data.product_id;
  const q = parsed.data.q?.trim() ?? "";
  let packs = new Map<string, number>();
  let ids: string[] = [];
  let matchedBy = "product";

  if (productId) {
    // A favourite: every variant of the product in the product's own order, with no limit.
    const { data, error } = await admin.from("product_variants").select("id").eq("product_id", productId).order("sort_order").order("id");
    if (error) {
      sendDbError(req, res, error);
      return;
    }
    ids = (data ?? []).map((v) => v.id);
  } else {
    // 1. Exact barcode first. A shared colour barcode returns several variants: the picker case.
    const { data: codes, error: codeErr } = await admin
      .from("variant_barcodes").select("variant_id, pack_quantity").eq("barcode", q);
    if (codeErr) {
      sendDbError(req, res, codeErr);
      return;
    }
    packs = new Map((codes ?? []).map((c) => [c.variant_id, Number(c.pack_quantity) || 1]));
    ids = [...packs.keys()];
    matchedBy = ids.length ? "barcode" : "search";

    // 2. Otherwise a case-insensitive substring on SKU or any translation's title.
    if (!ids.length) {
      const pattern = likePattern(q);
      const [bySku, byTitle] = await Promise.all([
        admin.from("product_variants").select("id").ilike("sku", pattern).limit(MAX_RESULTS),
        admin.from("product_translations").select("product_id").ilike("title", pattern).limit(MAX_RESULTS),
      ]);
      const productIds = [...new Set((byTitle.data ?? []).map((t) => t.product_id))];
      const byProduct = productIds.length
        ? await admin.from("product_variants").select("id").in("product_id", productIds).limit(MAX_RESULTS)
        : { data: [] as { id: string }[] };
      ids = [...new Set([...(bySku.data ?? []), ...(byProduct.data ?? [])].map((v) => v.id))].slice(0, MAX_RESULTS);
    }
  }
  if (!ids.length) {
    res.json({ matched_by: matchedBy, items: [] });
    return;
  }

  const [variants, avail, holds] = await Promise.all([
    admin.from("product_variants").select(`
      id, product_id, sku, price, on_hand,
      products ( kind, product_translations ( lang_code, title ), product_images ( url, sort_order ) ),
      variant_option_values ( product_option_values ( value, product_option_types ( name ) ) )
    `).in("id", ids),
    admin.from("product_variant_availability").select("variant_id, available_quantity, reserved_quantity").in("variant_id", ids),
    admin.from("reservations").select("variant_id, reservation_number, customer_name, quantity")
      .in("variant_id", ids).eq("status", "active"),
  ]);
  if (variants.error) {
    sendDbError(req, res, variants.error);
    return;
  }

  // S13 AC 15: a gift box lists its parts under the till line (titles and quantities, no prices).
  const boxIds = [...new Set((variants.data ?? []).filter((v) => v.products?.kind === "bundle").map((v) => v.product_id))];
  const { data: partRows } = boxIds.length
    ? await admin.from("bundle_parts").select("box_product_id, line_no, quantity, product_variants ( sku, products ( product_translations ( lang_code, title ) ) )")
      .in("box_product_id", boxIds).order("line_no")
    : { data: [] };
  const boxParts = new Map<string, { title: string; quantity: number }[]>();
  for (const p of partRows ?? []) {
    const t = p.product_variants?.products?.product_translations ?? [];
    const list = boxParts.get(p.box_product_id) ?? [];
    list.push({ title: t.find((x) => x.lang_code === "az")?.title ?? t[0]?.title ?? p.product_variants?.sku ?? "", quantity: p.quantity });
    boxParts.set(p.box_product_id, list);
  }

  const available = new Map<string, number | null>(
    (avail.data ?? []).map((a) => [a.variant_id, a.available_quantity === null ? null : Number(a.available_quantity)])
  );
  // Units held by active reservations: the till warns and asks for a confirm before a sale takes them (rule §3).
  const reserved = new Map<string, number>((avail.data ?? []).map((a) => [a.variant_id, Number(a.reserved_quantity ?? 0)]));
  // An "in" filter answers in no fixed order, so a favourite's variants are put back in theirs.
  const rows = productId ? [...(variants.data ?? [])].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)) : variants.data ?? [];
  const items = rows.map((v) => {
    const translations = v.products?.product_translations ?? [];
    const title = translations.find((t) => t.lang_code === "az")?.title ?? translations[0]?.title ?? v.sku ?? "";
    const images = [...(v.products?.product_images ?? [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    const avl = available.has(v.id) ? available.get(v.id)! : Number(v.on_hand);
    return {
      variant_id: v.id,
      product_id: v.product_id,
      sku: v.sku,
      title,
      image: images[0]?.url ?? null,
      options: (v.variant_option_values ?? []).map((o) => ({
        name: o.product_option_values?.product_option_types?.name ?? "",
        value: o.product_option_values?.value ?? "",
      })),
      price: Number(v.price),
      on_hand: Number(v.on_hand),
      available: avl,
      reserved_quantity: reserved.get(v.id) ?? 0,
      pack_quantity: packs.get(v.id) ?? 1,
      box_parts: v.products?.kind === "bundle" ? (boxParts.get(v.product_id) ?? []) : null,
      // Staff may see who holds the unit (M2c §9); only shown where nothing is free.
      // A gift box batch's hold (S13) has no customer: it shows by its number alone.
      reservations: avl !== null && avl <= 0
        ? (holds.data ?? []).filter((h) => h.variant_id === v.id).map((h) => ({ ...h, customer_name: h.customer_name ?? "" }))
        : [],
    };
  });
  res.json({ matched_by: matchedBy, items });
});

router.get("/admin/counter/bundles", requireTeam, guard("GET /admin/counter/bundles"), async (req: Request, res: Response): Promise<void> => {
  const { data, error } = await req.admin!
    .from("bundles")
    .select("id, name, bundle_price, bundle_lines ( variant_id, quantity, product_variants ( sku, price, on_hand, track_stock, products ( product_translations ( lang_code, title ) ) ) )")
    .eq("is_active", true).order("name");
  if (error) {
    sendDbError(req, res, error);
    return;
  }

  const allVariantIds = (data ?? []).flatMap((b: any) => (b.bundle_lines ?? []).map((l: any) => l.variant_id));
  const { data: availRows } = allVariantIds.length > 0
    ? await req.admin!.from("product_variant_availability").select("variant_id, available_quantity").in("variant_id", allVariantIds)
    : { data: [] };
  const availMap = new Map<string, number | null>(
    (availRows ?? []).map((a: any) => [a.variant_id, a.available_quantity === null ? null : Number(a.available_quantity)])
  );

  res.json((data ?? []).map((b: any) => {
    let minTracked: number | null = null;
    const lines = (b.bundle_lines ?? []).map((l: any) => {
      const pv = l.product_variants;
      const t = pv?.products?.product_translations ?? [];
      const trackStock = pv?.track_stock !== false;
      const compAvail = availMap.has(l.variant_id) ? availMap.get(l.variant_id)! : (trackStock ? Number(pv?.on_hand ?? 0) : null);
      if (trackStock && compAvail !== null) {
        const canMake = Math.floor(compAvail / (l.quantity || 1));
        minTracked = minTracked === null ? canMake : Math.min(minTracked, canMake);
      }
      return {
        variant_id: l.variant_id,
        quantity: l.quantity,
        title: t.find((x: any) => x.lang_code === "az")?.title ?? t[0]?.title ?? pv?.sku ?? "",
        price: Number(pv?.price ?? 0),
        on_hand: Number(pv?.on_hand ?? 0),
        track_stock: trackStock,
        available: compAvail,
      };
    });

    return {
      id: b.id,
      name: b.name,
      bundle_price: b.bundle_price === null ? null : Number(b.bundle_price),
      available: minTracked,
      lines,
    };
  }));
});

export default router;
