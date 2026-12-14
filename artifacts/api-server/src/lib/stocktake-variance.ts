import type { DbHandle } from "./store-db";
import type { Database } from "@workspace/supabase-types";
import { variantHasCost } from "./variant-cost";
import {
  countWindow,
  latestSnapshotLine,
  movedBetweenCounts,
  timestampMicros,
  zonesNeedOwner,
} from "./stocktake-variance-rules";

export interface StocktakeContributingLine {
  id: string;
  stocktake_id: string;
  variant_id: string;
  counter_id: string;
  counter_name: string | null;
  counted_quantity: number;
  location_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface StocktakeVarianceItem {
  variant_id: string;
  sku: string | null;
  product_title: string;
  product_translations: Array<{ lang_code: string; title: string }>;
  category_name: string | null;
  scan_count: number;
  resolution_status: string;
  counted_quantity: number;
  snapshot_on_hand: number;
  current_on_hand: number;
  variance_quantity: number;
  unit_cost: number;
  opening_unit_cost: number | null;
  opening_cost_is_free: boolean;
  variance_value: number;
  is_unvalued: boolean;
  has_cost: boolean;
  has_interleaved_movements: boolean;
  interleaved_window?: { start: string; end: string } | null;
  contributing_lines: StocktakeContributingLine[];
}

interface RawStocktakeLine {
  id: string;
  stocktake_id: string;
  variant_id: string;
  counter_id: string;
  counted_quantity: number | string;
  location_note?: string | null;
  created_at: string;
  updated_at?: string | null;
  users?: { full_name?: string | null } | null;
}

interface RawVariantRow {
  id: string;
  sku: string | null;
  on_hand: number | string;
  products?: {
    title?: string | null;
    product_translations?: Array<{ lang_code: string; title: string }> | null;
    categories?: { name?: string | null } | null;
    product_categories?: Array<{
      categories?: {
        slug?: string | null;
        category_translations?: Array<{ lang_code: string; title: string }> | null;
      } | null;
    }> | null;
  } | null;
}

function resolveProductTitle(vInfo: RawVariantRow | undefined): string {
  const translations = vInfo?.products?.product_translations ?? [];
  const translated =
    translations.find((t) => t.lang_code === "az")?.title ?? translations[0]?.title;
  return translated ?? vInfo?.products?.title ?? "Unknown Product";
}

function resolveCategoryName(vInfo: RawVariantRow | undefined): string | null {
  const firstCat = vInfo?.products?.product_categories?.[0]?.categories;
  if (firstCat) {
    const translations = firstCat.category_translations ?? [];
    return (
      translations.find((t) => t.lang_code === "az")?.title ??
      translations[0]?.title ??
      firstCat.slug ??
      null
    );
  }
  return vInfo?.products?.categories?.name ?? null;
}

export async function computeStocktakeVariance(
  admin: DbHandle,
  stocktakeId: string,
) {
  const stQuery = admin.from("stocktakes").select("*").eq("id", stocktakeId);
  const { data: stocktake, error: stErr } =
    typeof stQuery.maybeSingle === "function"
      ? await stQuery.maybeSingle()
      : await stQuery.single();

  if (stErr) throw new Error(stErr.message || "Failed to load stocktake");
  if (!stocktake) throw new Error("Stocktake not found");

  const { data: rawLines, error: linesErr } = await admin
    .from("stocktake_lines")
    .select(
      "id, stocktake_id, variant_id, counter_id, counted_quantity, location_note, created_at, updated_at, users(full_name)",
    )
    .eq("stocktake_id", stocktakeId);

  if (linesErr) throw new Error(linesErr.message || "Failed to fetch stocktake lines");

  const lines = (rawLines ?? []) as unknown as RawStocktakeLine[];
  const lineIds = lines.map((l) => l.id);

  const { data: snapshots, error: snapErr } =
    lineIds.length > 0
      ? await admin
          .from("stocktake_line_snapshots")
          .select("line_id, snapshot_on_hand, captured_at")
          .in("line_id", lineIds)
      : { data: [] as Array<{ line_id: string; snapshot_on_hand: number; captured_at: string }>, error: null };

  if (snapErr) throw new Error(snapErr.message || "Failed to fetch snapshots");

  const snapshotMap = new Map<string, number>();
  const capturedMap = new Map<string, string>();
  (snapshots ?? []).forEach((s) => {
    snapshotMap.set(s.line_id, Number(s.snapshot_on_hand));
    capturedMap.set(s.line_id, s.captured_at);
  });

  for (const line of lines) {
    if (!snapshotMap.has(line.id)) {
      throw new Error(`Missing snapshot for stocktake line ${line.id} (variant ${line.variant_id})`);
    }
  }

  const { data: resolutions, error: resErr } = await admin
    .from("stocktake_resolutions")
    .select("*")
    .eq("stocktake_id", stocktakeId);

  if (resErr) throw new Error(resErr.message || "Failed to fetch stocktake resolutions");

  const resolutionMap = new Map<string, NonNullable<typeof resolutions>[number]>();
  (resolutions ?? []).forEach((r) => resolutionMap.set(r.variant_id, r));

  const variantIds: string[] = Array.from(new Set(lines.map((l) => String(l.variant_id))));

  const { data: rawVariants, error: varErr } =
    variantIds.length > 0
      ? await admin
          .from("product_variants")
          .select(
            "id, sku, on_hand, products(product_translations(lang_code, title), product_categories(categories(slug, category_translations(lang_code, title))))",
          )
          .in("id", variantIds)
      : { data: [], error: null };

  if (varErr) throw new Error(varErr.message || "Failed to fetch variants");

  const variants = (rawVariants ?? []) as unknown as RawVariantRow[];
  const variantMap = new Map<string, RawVariantRow>();
  variants.forEach((v) => variantMap.set(v.id, v));

  const { data: costs, error: costErr } =
    variantIds.length > 0
      ? await admin
          .from("variant_costs")
          .select("variant_id, cost_price, cost_is_free, opening_cost, avg_cost")
          .in("variant_id", variantIds)
      : {
          data: [] as Array<{
            variant_id: string;
            cost_price: number;
            cost_is_free: boolean;
            opening_cost: number | null;
            avg_cost: number | null;
          }>,
          error: null,
        };

  if (costErr) throw new Error(costErr.message || "Failed to fetch variant costs");

  const costMap = new Map<string, number>();
  const hasCostSet = new Set<string>();
  (costs ?? []).forEach((c) => {
    costMap.set(c.variant_id, Number(c.cost_price ?? 0));
    if (variantHasCost(c)) hasCostSet.add(c.variant_id);
  });

  const openingCostMap = new Map<string, number>();
  const openingFreeSet = new Set<string>();
  if (stocktake.is_opening_count) {
    const { data: openingCosts, error: openErr } = await admin
      .from("stocktake_opening_costs")
      .select("variant_id, opening_unit_cost, cost_is_free")
      .eq("stocktake_id", stocktakeId);

    if (openErr) throw new Error(openErr.message || "Failed to fetch opening costs");
    (openingCosts ?? []).forEach((oc) => {
      openingCostMap.set(oc.variant_id, Number(oc.opening_unit_cost));
      if (oc.cost_is_free) openingFreeSet.add(oc.variant_id);
    });
  }

  // Moves between counts (as post_stocktake, audit finding 5): read only the movements inside the snapshots'
  // captured_at range, widened by a millisecond each way; the exact test is done in microseconds below.
  const snapMicros = (snapshots ?? []).map((s) => timestampMicros(s.captured_at)).filter((us) => !Number.isNaN(us));
  const minWindowIso =
    snapMicros.length > 0 ? new Date(Math.floor(Math.min(...snapMicros) / 1000)).toISOString() : null;
  const maxWindowIso =
    snapMicros.length > 0 ? new Date(Math.floor(Math.max(...snapMicros) / 1000) + 1).toISOString() : null;

  type MovQuery = PromiseLike<{ data: Array<{ id: string; variant_id: string; created_at: string }> | null; error: { message?: string } | null }> & {
    gte?: (col: string, val: string) => MovQuery;
    lte?: (col: string, val: string) => MovQuery;
  };
  let movQuery: MovQuery | null =
    variantIds.length > 0
      ? (admin
          .from("stock_movements")
          .select("id, variant_id, created_at")
          .in("variant_id", variantIds) as unknown as MovQuery)
      : null;
  if (movQuery && minWindowIso && typeof movQuery.gte === "function") {
    movQuery = movQuery.gte("created_at", minWindowIso);
  }
  if (movQuery && maxWindowIso && typeof movQuery.lte === "function") {
    movQuery = movQuery.lte("created_at", maxWindowIso);
  }

  const { data: recentMovements, error: movErr } = movQuery
    ? await movQuery
    : { data: [] as Array<{ id: string; variant_id: string; created_at: string }>, error: null };

  if (movErr) throw new Error(movErr.message || "Failed to fetch stock movements");

  const linesByVariant = new Map<string, RawStocktakeLine[]>();
  lines.forEach((l) => {
    const list = linesByVariant.get(l.variant_id) ?? [];
    list.push(l);
    linesByVariant.set(l.variant_id, list);
  });

  const items: StocktakeVarianceItem[] = [];

  for (const variantId of variantIds) {
    const vLines = linesByVariant.get(variantId) ?? [];
    const vInfo = variantMap.get(variantId);
    const openingUnitCost = openingCostMap.has(variantId)
      ? openingCostMap.get(variantId)!
      : null;
    const variantCost = costMap.get(variantId);
    // An opening count's opening cost is used only for an item with no cost (audit finding 4).
    const hasCost = hasCostSet.has(variantId);
    const unitCost = hasCost ? (variantCost ?? 0) : (openingUnitCost ?? 0);
    const currentOnHand = Number(vInfo?.on_hand ?? 0);
    const productTitle = resolveProductTitle(vInfo);
    const categoryName = resolveCategoryName(vInfo);

    const res = resolutionMap.get(variantId);

    // The chosen line's snapshot for an override, else the latest snapshot by captured_at (as post_stocktake).
    const captured = vLines.map((l) => ({ ...l, captured_at: capturedMap.get(l.id) ?? l.created_at }));
    const latestLine = latestSnapshotLine(captured);
    const chosenLine =
      res?.resolution_type === "override" && res.chosen_line_id
        ? vLines.find((l) => l.id === res.chosen_line_id)
        : null;
    const effectiveLine = chosenLine ?? latestLine;
    const snapshotOnHand = effectiveLine ? snapshotMap.get(effectiveLine.id) : undefined;
    if (snapshotOnHand === undefined) {
      throw new Error(
        `Missing snapshot for stocktake line ${effectiveLine?.id} (variant ${variantId})`,
      );
    }

    // Moved between its first and last count (ST009 at posting unless the owner resolved it).
    const window = countWindow(captured);
    const hasInterleaved = movedBetweenCounts(
      window,
      (recentMovements ?? []).filter((m) => m.variant_id === variantId),
    );

    let countedQuantity = 0;
    let resolutionStatus = "single";

    const isStale = Boolean(
      res &&
        (vLines.length !== Number(res.resolved_line_count) ||
          (vLines.length > 0 &&
            Math.max(
              ...vLines.map((l) =>
                Math.max(
                  new Date(String(l.created_at)).getTime(),
                  new Date(String(l.updated_at || l.created_at)).getTime(),
                ),
              ),
            ) > new Date(String(res.resolved_latest_line_at)).getTime())),
    );

    if (res && !isStale) {
      countedQuantity = Number(res.resolved_quantity);
      resolutionStatus = res.resolution_type === "override" ? "override_resolved" : "sum_resolved";
    } else if (res && isStale) {
      countedQuantity = Number(res.resolved_quantity);
      resolutionStatus = "unresolved_conflict";
    } else if (vLines.length === 1) {
      countedQuantity = Number(vLines[0].counted_quantity);
      resolutionStatus = "single";
    } else {
      // Zones compared as stocktake_zone_key (audit finding 6); a move between counts needs the owner too (5).
      countedQuantity = vLines.reduce((acc, l) => acc + Number(l.counted_quantity), 0);
      resolutionStatus = zonesNeedOwner(vLines) || hasInterleaved ? "unresolved_conflict" : "sum_defaulted";
    }

    const varianceQty = Number((countedQuantity - snapshotOnHand).toFixed(3));
    const varianceVal = Number((varianceQty * unitCost).toFixed(2));
    const isUnvalued = unitCost <= 0;

    items.push({
      variant_id: variantId,
      sku: vInfo?.sku ?? null,
      product_title: productTitle,
      product_translations: vInfo?.products?.product_translations ?? [],
      category_name: categoryName,
      scan_count: vLines.length,
      resolution_status: resolutionStatus,
      counted_quantity: countedQuantity,
      snapshot_on_hand: snapshotOnHand,
      current_on_hand: currentOnHand,
      variance_quantity: varianceQty,
      unit_cost: unitCost,
      opening_unit_cost: openingUnitCost,
      opening_cost_is_free: openingFreeSet.has(variantId),
      variance_value: varianceVal,
      is_unvalued: isUnvalued,
      has_cost: hasCost,
      has_interleaved_movements: hasInterleaved,
      interleaved_window: window,
      contributing_lines: vLines.map((l) => ({
        id: l.id,
        stocktake_id: l.stocktake_id,
        variant_id: l.variant_id,
        counter_id: l.counter_id,
        counter_name: l.users?.full_name ?? null,
        counted_quantity: Number(l.counted_quantity),
        location_note: l.location_note ?? null,
        created_at: l.created_at,
        updated_at: l.updated_at ?? l.created_at,
      })),
    });
  }

  // Sort by ABS(variance_value) DESC
  items.sort((a, b) => Math.abs(b.variance_value) - Math.abs(a.variance_value));

  const { count: totalVariants } = await admin
    .from("product_variants")
    .select("id", { count: "exact", head: true })
    .eq("track_stock", true);

  const totalStoreVariants = Number(totalVariants ?? 0);
  const uncountedVariants = Math.max(0, totalStoreVariants - items.length);

  let shrinkageValue = 0;
  let unvaluedShrinkageUnits = 0;
  let discrepantItems = 0;
  let unresolvedCount = 0;

  for (const it of items) {
    if (it.variance_quantity < 0) {
      if (it.unit_cost > 0) shrinkageValue += Math.abs(it.variance_value);
      else unvaluedShrinkageUnits += Math.abs(it.variance_quantity);
    }
    if (it.variance_quantity !== 0) discrepantItems++;
    if (it.resolution_status === "unresolved_conflict") unresolvedCount++;
  }

  return {
    stocktake,
    items,
    summary: {
      shrinkage_value: Number(shrinkageValue.toFixed(2)),
      unvalued_shrinkage_units: Number(unvaluedShrinkageUnits.toFixed(3)),
      total_items_counted: items.length,
      discrepant_items_count: discrepantItems,
      uncounted_variants_count: uncountedVariants,
      unresolved_conflicts_count: unresolvedCount,
    },
  };
}
