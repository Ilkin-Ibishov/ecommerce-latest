/**
 * #712: turn raw stock movement reference IDs (UUIDs) into human-readable labels like GR-2026-0007 or #1001.
 * Batched by reference_type (at most one query per type on the 25-row page) so the modal never shows raw UUIDs.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface MovementRef {
  reference_type: string | null;
  reference_id: string | null;
}

type AdminClient = { from: (table: string) => any };

function uniqueUuids(rows: MovementRef[], types: ReadonlySet<string>): string[] {
  const out = new Set<string>();
  for (const r of rows) {
    if (r.reference_type && types.has(r.reference_type) && r.reference_id && UUID_RE.test(r.reference_id)) {
      out.add(r.reference_id);
    }
  }
  return [...out];
}

export async function resolveMovementReferenceLabels(
  admin: AdminClient,
  rows: MovementRef[],
): Promise<Map<string, string>> {
  const labels = new Map<string, string>();
  const key = (type: string, id: string) => `${type}:${id}`;

  const lineIds = uniqueUuids(rows, new Set(["goods_receipt_line"]));
  const receiptIds = new Set(uniqueUuids(rows, new Set(["goods_receipt"])));
  const lineToReceipt = new Map<string, string>();

  if (lineIds.length > 0) {
    try {
      const { data } = await admin.from("goods_receipt_lines").select("id, receipt_id").in("id", lineIds);
      for (const row of (data ?? []) as Array<{ id: string; receipt_id: string }>) {
        if (row.id && row.receipt_id) {
          lineToReceipt.set(row.id, row.receipt_id);
          receiptIds.add(row.receipt_id);
        }
      }
    } catch { /* best-effort labels */ }
  }

  if (receiptIds.size > 0) {
    try {
      const receiptMap = new Map<string, string>();
      const { data } = await admin.from("goods_receipts").select("id, receipt_number").in("id", [...receiptIds]);
      for (const row of (data ?? []) as Array<{ id: string; receipt_number: string }>) {
        if (row.id && row.receipt_number) {
          receiptMap.set(row.id, row.receipt_number);
          labels.set(key("goods_receipt", row.id), row.receipt_number);
        }
      }
      for (const [lineId, recId] of lineToReceipt) {
        const num = receiptMap.get(recId);
        if (num) labels.set(key("goods_receipt_line", lineId), num);
      }
    } catch { /* best-effort labels */ }
  }

  const orderIds = uniqueUuids(rows, new Set(["order"]));
  if (orderIds.length > 0) {
    try {
      const { data } = await admin.from("orders").select("id, order_number").in("id", orderIds);
      for (const row of (data ?? []) as Array<{ id: string; order_number: number | null }>) {
        if (row.id) {
          const num = row.order_number != null ? `#${row.order_number}` : `#${row.id.slice(0, 8).toUpperCase()}`;
          labels.set(key("order", row.id), num);
        }
      }
    } catch { /* best-effort labels */ }
  }

  const stocktakeIds = uniqueUuids(rows, new Set(["stocktake"]));
  if (stocktakeIds.length > 0) {
    try {
      const { data } = await admin.from("stocktakes").select("id, stocktake_number").in("id", stocktakeIds);
      for (const row of (data ?? []) as Array<{ id: string; stocktake_number: string }>) {
        if (row.id && row.stocktake_number) labels.set(key("stocktake", row.id), row.stocktake_number);
      }
    } catch { /* best-effort labels */ }
  }

  const saleIds = uniqueUuids(rows, new Set(["counter_sale"]));
  if (saleIds.length > 0) {
    try {
      const { data } = await admin.from("counter_sales").select("id, sale_number").in("id", saleIds);
      for (const row of (data ?? []) as Array<{ id: string; sale_number: number | null }>) {
        if (row.id && row.sale_number != null) labels.set(key("counter_sale", row.id), `#${row.sale_number}`);
      }
    } catch { /* best-effort labels */ }
  }

  return labels;
}
