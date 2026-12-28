import { randomUUID } from "node:crypto";
import type { TestStore } from "../../../api-server/tests/helpers/test-store";
import type { AuthSession } from "../../../api-server/tests/helpers/auth";
import { generatePhone } from "../../../api-server/tests/helpers/isolation";
import { apiAs } from "./journey-store";
import { createProduct, type ProductSpec } from "./journey-catalog";

/**
 * Till journeys (rules §5, §6, §11): goods the till can find by name, SKU or barcode, a prepared gift box, a till
 * customer for debt and an open cash box. Everything goes through the owner's API; the service client only adds what
 * the admin API takes elsewhere (a SKU, a barcode).
 */
const stamp = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

export interface TillItem { variantId: string; title: string; sku: string; barcode: string }

/** A single product with its own SKU and barcode, stocked by `spec.quantity`. */
export async function createTillItem(store: TestStore, owner: AuthSession, spec: ProductSpec): Promise<TillItem> {
  const product = await createProduct(store, owner, spec);
  const variantId = product.variantIds[0]!;
  const sku = `JRN-${stamp()}`;
  const barcode = `299${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const skuSet = await store.db.from("product_variants").update({ sku }).eq("id", variantId);
  if (skuSet.error) throw new Error(`[createTillItem] sku: ${skuSet.error.message}`);
  const code = await store.db.from("variant_barcodes").insert({ variant_id: variantId, barcode, source: "internal" });
  if (code.error) throw new Error(`[createTillItem] barcode: ${code.error.message}`);
  return { variantId, title: spec.title, sku, barcode };
}

/** A gift box of `parts` (one of each) at `price`, with `boxes` prepared by one batch (rules §11). */
export async function createGiftBox(
  store: TestStore, owner: AuthSession, name: string, price: number, parts: TillItem[], boxes: number,
): Promise<TillItem> {
  const box = await apiAs<{ id: string }>(store, owner, "POST", "/admin/gift-boxes",
    { name, price, parts: parts.map((p) => ({ variant_id: p.variantId, quantity: 1 })) });
  if (box.status !== 201) throw new Error(`[createGiftBox] ${box.status} ${JSON.stringify(box.body)}`);
  const batch = await apiAs<{ id: string }>(store, owner, "POST", `/admin/gift-boxes/${box.body.id}/batches`, { planned: boxes });
  if (batch.status !== 201) throw new Error(`[createGiftBox] batch ${batch.status} ${JSON.stringify(batch.body)}`);
  const done = await apiAs(store, owner, "POST", `/admin/assembly-batches/${batch.body.id}/confirm`, { boxes, idempotency_key: randomUUID() });
  if (done.status !== 200) throw new Error(`[createGiftBox] confirm ${done.status} ${JSON.stringify(done.body)}`);
  const detail = await apiAs<{ variant_id: string }>(store, owner, "GET", `/admin/gift-boxes/${box.body.id}`);
  const barcode = `298${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const code = await store.db.from("variant_barcodes").insert({ variant_id: detail.body.variant_id, barcode, source: "internal" });
  if (code.error) throw new Error(`[createGiftBox] barcode: ${code.error.message}`);
  return { variantId: detail.body.variant_id, title: name, sku: "", barcode };
}

/** A till customer (name and phone) the seller can put debt on. */
export async function createTillCustomer(store: TestStore, user: AuthSession, name: string): Promise<{ id: string; phone: string }> {
  const phone = generatePhone();
  const res = await apiAs<{ customer_id: string }>(store, user, "POST", "/admin/counter/customers", { name, phone });
  if (res.status !== 201) throw new Error(`[createTillCustomer] ${res.status} ${JSON.stringify(res.body)}`);
  return { id: res.body.customer_id, phone };
}

/** The owner's first count opens the cash box (rules §6); `counts` maps a denomination to how many. */
export async function openCashBox(store: TestStore, owner: AuthSession, counts: Record<string, number>): Promise<void> {
  const res = await apiAs(store, owner, "POST", "/admin/cash/start", { counts });
  if (res.status !== 201) throw new Error(`[openCashBox] ${res.status} ${JSON.stringify(res.body)}`);
}

export interface SaleRow {
  id: string; sale_number: number; status: string; total_amount: number; owner_discount: number;
  approval_reasons: string[] | null; customer_id: string | null; payments: Record<string, number>;
}

/** A till sale of the store by its receipt number, with its payment legs by method. */
export async function tillSale(store: TestStore, saleNumber: number): Promise<SaleRow> {
  const { data, error } = await store.db.from("counter_sales")
    .select("id, sale_number, status, total_amount, owner_discount, approval_reasons, customer_id, counter_sale_payments ( method, amount )")
    .eq("store_id", store.id).eq("sale_number", saleNumber).single();
  if (error || !data) throw new Error(`[tillSale] #${saleNumber}: ${error?.message}`);
  const { counter_sale_payments: legs, ...sale } = data as unknown as Omit<SaleRow, "payments"> & { counter_sale_payments: { method: string; amount: number }[] };
  return { ...sale, total_amount: Number(sale.total_amount), owner_discount: Number(sale.owner_discount),
    payments: Object.fromEntries(legs.map((l) => [l.method, Number(l.amount)])) };
}

/** Stock moved by a sale or return (`reference_id`), summed per variant. */
export async function movedBy(store: TestStore, referenceId: string): Promise<Record<string, number>> {
  const { data, error } = await store.db.from("stock_movements").select("variant_id, quantity_delta")
    .eq("store_id", store.id).eq("reference_id", referenceId);
  if (error) throw new Error(`[movedBy] ${error.message}`);
  const out: Record<string, number> = {};
  for (const m of data ?? []) out[m.variant_id] = (out[m.variant_id] ?? 0) + Number(m.quantity_delta);
  return out;
}
