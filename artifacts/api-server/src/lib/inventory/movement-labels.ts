import { logger } from "../logger";

/**
 * #712: turn raw stock movement reference IDs (UUIDs) into human-readable labels like GR-2026-0007 or #1001.
 * Batched by reference_type (independent lookups run in parallel) so the modal never shows raw UUIDs.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface MovementRef {
  reference_type: string | null;
  reference_id: string | null;
}

type QueryError = { message?: string; code?: string } | null;
type QueryResult = PromiseLike<{ data: unknown; error: QueryError }>;
export type LabelTable = "goods_receipt_lines" | "goods_receipts" | "orders" | "stocktakes" | "counter_sales";

export interface MovementLabelClient {
  from: (table: LabelTable) => {
    select: (cols: string) => {
      in: (col: "id", ids: string[]) => QueryResult;
    };
  };
}

function uniqueUuids(rows: ReadonlyArray<MovementRef>, types: ReadonlySet<string>): string[] {
  const out = new Set<string>();
  for (const r of rows) {
    if (r.reference_type && types.has(r.reference_type) && r.reference_id && UUID_RE.test(r.reference_id)) {
      out.add(r.reference_id);
    }
  }
  return [...out];
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function fetchBatch(
  admin: MovementLabelClient,
  table: LabelTable,
  cols: string,
  ids: string[],
): Promise<ReadonlyArray<Record<string, unknown>>> {
  if (ids.length === 0) return [];
  try {
    const { data, error } = await admin.from(table).select(cols).in("id", ids);
    if (error) {
      logger.warn({ table, code: error.code, err: error.message }, "movement label lookup failed");
      return [];
    }
    return Array.isArray(data) ? data.filter(isRecord) : [];
  } catch (err) {
    logger.warn({ table, err }, "movement label lookup threw");
    return [];
  }
}

export async function resolveMovementReferenceLabels(
  admin: MovementLabelClient,
  rows: ReadonlyArray<MovementRef>,
): Promise<Map<string, string>> {
  const labels = new Map<string, string>();
  const key = (type: string, id: string) => `${type}:${id}`;

  const lineIds = uniqueUuids(rows, new Set(["goods_receipt_line"]));
  const directReceiptIds = uniqueUuids(rows, new Set(["goods_receipt"]));
  const orderIds = uniqueUuids(rows, new Set(["order"]));
  const stocktakeIds = uniqueUuids(rows, new Set(["stocktake"]));
  const saleIds = uniqueUuids(rows, new Set(["counter_sale"]));

  const resolveReceipts = async (): Promise<void> => {
    const receiptIds = new Set(directReceiptIds);
    const lineToReceipt = new Map<string, string>();

    const lineRows = await fetchBatch(admin, "goods_receipt_lines", "id, receipt_id", lineIds);
    for (const row of lineRows) {
      const id = str(row.id);
      const receiptId = str(row.receipt_id);
      if (id && receiptId) {
        lineToReceipt.set(id, receiptId);
        receiptIds.add(receiptId);
      }
    }

    const receiptRows = await fetchBatch(admin, "goods_receipts", "id, receipt_number", [...receiptIds]);
    const receiptMap = new Map<string, string>();
    for (const row of receiptRows) {
      const id = str(row.id);
      const receiptNumber = str(row.receipt_number);
      if (id && receiptNumber) {
        receiptMap.set(id, receiptNumber);
        labels.set(key("goods_receipt", id), receiptNumber);
      }
    }
    for (const [lineId, recId] of lineToReceipt) {
      const num = receiptMap.get(recId);
      if (num) labels.set(key("goods_receipt_line", lineId), num);
    }
  };

  const resolveOrders = async (): Promise<void> => {
    const orderRows = await fetchBatch(admin, "orders", "id, order_number", orderIds);
    for (const row of orderRows) {
      const id = str(row.id);
      if (!id) continue;
      const num = row.order_number != null ? `#${String(row.order_number)}` : `#${id.slice(0, 8).toUpperCase()}`;
      labels.set(key("order", id), num);
    }
  };

  const resolveStocktakes = async (): Promise<void> => {
    const stocktakeRows = await fetchBatch(admin, "stocktakes", "id, stocktake_number", stocktakeIds);
    for (const row of stocktakeRows) {
      const id = str(row.id);
      const num = str(row.stocktake_number);
      if (id && num) labels.set(key("stocktake", id), num);
    }
  };

  const resolveSales = async (): Promise<void> => {
    const saleRows = await fetchBatch(admin, "counter_sales", "id, sale_number", saleIds);
    for (const row of saleRows) {
      const id = str(row.id);
      if (id && row.sale_number != null) labels.set(key("counter_sale", id), `#${String(row.sale_number)}`);
    }
  };

  await Promise.all([resolveReceipts(), resolveOrders(), resolveStocktakes(), resolveSales()]);
  return labels;
}
