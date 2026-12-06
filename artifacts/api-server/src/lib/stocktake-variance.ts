import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@workspace/supabase-types";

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
  variance_value: number;
  is_unvalued: boolean;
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
  admin: SupabaseClient<Database>,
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
  (snapshots ?? []).forEach((s) => snapshotMap.set(s.line_id, Number(s.snapshot_on_hand)));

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
          .select("variant_id, cost_price")
          .in("variant_id", variantIds)
      : { data: [] as Array<{ variant_id: string; cost_price: number | null }>, error: null };

  if (costErr) throw new Error(costErr.message || "Failed to fetch variant costs");

  const costMap = new Map<string, number>();
  (costs ?? []).forEach((c) => costMap.set(c.variant_id, Number(c.cost_price ?? 0)));

  const openingCostMap = new Map<string, number>();
  if (stocktake.is_opening_count) {
    const { data: openingCosts, error: openErr } = await admin
      .from("stocktake_opening_costs")
      .select("variant_id, opening_unit_cost")
      .eq("stocktake_id", stocktakeId);

    if (openErr) throw new Error(openErr.message || "Failed to fetch opening costs");
    (openingCosts ?? []).forEach((oc) =>
      openingCostMap.set(oc.variant_id, Number(oc.opening_unit_cost)),
    );
  }

  // Interleaved movements check (R5): bound query to the count window so we
  // never scan a variant's entire historical ledger.
  const lineTimestamps = lines
    .map((l) => Date.parse(l.created_at))
    .filter((ms) => !Number.isNaN(ms));
  const snapTimestamps = (snapshots ?? [])
    .map((s) => Date.parse(s.captured_at))
    .filter((ms) => !Number.isNaN(ms));
  const allTimestamps = [...lineTimestamps, ...snapTimestamps];
  const minWindowIso =
    allTimestamps.length > 0 ? new Date(Math.min(...allTimestamps)).toISOString() : null;
  const maxWindowIso =
    lineTimestamps.length > 0 ? new Date(Math.max(...lineTimestamps)).toISOString() : null;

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
    const unitCost =
      variantCost !== undefined && variantCost > 0
        ? variantCost
        : (openingUnitCost ?? variantCost ?? 0);
    const currentOnHand = Number(vInfo?.on_hand ?? 0);
    const productTitle = resolveProductTitle(vInfo);
    const categoryName = resolveCategoryName(vInfo);

    const res = resolutionMap.get(variantId);

    // R5 / F2: Reconcile against chosen line snapshot if override, or latest snapshot otherwise
    const sortedLines = [...vLines].sort(
      (a, b) => new Date(String(b.created_at)).getTime() - new Date(String(a.created_at)).getTime(),
    );
    const latestLine = sortedLines[0];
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

    // R5: Interleaved movements check
    const timestamps = vLines.map((l) => new Date(String(l.created_at)).getTime());
    const earliestTime = Math.min(...timestamps);
    const latestTime = Math.max(...timestamps);
    const hasInterleaved =
      earliestTime < latestTime &&
      (recentMovements ?? []).some((m) => {
        const mTime = new Date(String(m.created_at)).getTime();
        return m.variant_id === variantId && mTime > earliestTime && mTime < latestTime;
      });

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
      // R3: Distinct location notes check
      const validNotes = vLines.map((l) => String(l.location_note ?? "").trim()).filter(Boolean);
      const isDistinctLocations =
        validNotes.length === vLines.length && new Set(validNotes).size === vLines.length;
      countedQuantity = vLines.reduce((acc, l) => acc + Number(l.counted_quantity), 0);
      resolutionStatus = isDistinctLocations ? "sum_defaulted" : "unresolved_conflict";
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
      variance_value: varianceVal,
      is_unvalued: isUnvalued,
      has_interleaved_movements: hasInterleaved,
      interleaved_window:
        earliestTime < latestTime
          ? {
              start: new Date(earliestTime).toISOString(),
              end: new Date(latestTime).toISOString(),
            }
          : null,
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
