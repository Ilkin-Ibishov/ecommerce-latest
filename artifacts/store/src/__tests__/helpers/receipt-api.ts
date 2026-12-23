// A small receipt API for the fast-entry tests: products to find, one draft receipt, and a log of what was saved.
import { vi } from "vitest";
import { ApiError } from "@/lib/api-client";

export const item = (id: string, sku: string, title: string, over: Record<string, unknown> = {}) => ({
  variant_id: id, product_id: `p-${id}`, sku, title, image: null, options: [], price: 145, on_hand: 44, available: 44,
  reserved_quantity: 0, pack_quantity: 1, reservations: [], ...over,
});
export const CANDLE = item("v-candle", "GG-CND-001-3PC", "Aromatik Soya Şam Dəsti (3-lü)", { price: 42 });
export const BLACK = item("v-blk", "GG-WCH-001-BLK", "Klassik Kişi Saat Dəsti");
export const BROWN = item("v-brn", "GG-WCH-001-BRN", "Klassik Kişi Saat Dəsti");
export const TOWER = item("v-tower", "GG-SUV-002-BRZ", "Qız Qalası Bürünc Suveniri");
export const CODES = { tower: "4760001000165", candle: "4760001000110", unknown: "4760009999999" };

export interface SavedLine { variant_id: string; quantity: number; unit_cost?: number; sort_order: number }

export function receiptApi() {
  const names: Record<string, unknown[]> = { "şam": [CANDLE], saat: [BLACK, BROWN], "123456": [TOWER] };
  const codes: Record<string, unknown> = { [CODES.tower]: TOWER, [CODES.candle]: CANDLE };
  const state = {
    saved: [] as SavedLine[],
    /** The id sent with each entry, a failed one included. */
    entryIds: [] as string[],
    /** Answers as the API that joins lines: the same product grows its line. Off: as the API before it. */
    joins: false,
    /** Extra fields of the lines, by variant, as the newer API sends them. */
    lineFields: {} as Record<string, Record<string, unknown>>,
    /** Holds a saved cost or quantity until it is released. */
    holdUpdate: null as Promise<void> | null,
    failUpdate: false,
    calls: [] as string[],
    failSave: false,
    /** Bodies of POST /admin/products, and the error it answers with instead of a product. */
    products: [] as Array<Record<string, unknown>>,
    productError: null as Error | null,
    failVariants: false,
    failRead: false,
    /** Holds every lookup until it is released, for tests of a slow answer. */
    hold: null as Promise<void> | null,
    receipt: {
      id: "r-1", receipt_number: "GR-1", supplier_id: "s-2", supplier_name: "Baku Gift", posting_date: "2026-12-22T00:00:00Z",
      reference_note: null, note: null, status: "draft", transaction_id: null, total_quantity: 0, additional_costs: 0,
      created_at: "", updated_at: "",
    } as Record<string, unknown>,
    suppliers: [{ id: "s-1", name: "Aroma", is_active: true }, { id: "s-2", name: "Baku Gift", is_active: true }] as unknown,
  };
  const adminJson = vi.fn(async (url: string, init?: RequestInit): Promise<unknown> => {
    state.calls.push(`${init?.method ?? "GET"} ${url}`);
    const { pathname } = new URL(url, "http://x");
    if (pathname === "/api/admin/counter/lookup") {
      const { q } = JSON.parse(String(init?.body)) as { q: string };
      state.calls[state.calls.length - 1] += ` q=${q}`;
      if (state.hold) await state.hold;
      if (codes[q]) return { matched_by: "barcode", items: [codes[q]] };
      return { matched_by: "search", items: names[q] ?? [] };
    }
    if (pathname.startsWith("/api/inventory/scan/")) {
      const hit = codes[decodeURIComponent(pathname.split("/").pop()!)] as typeof TOWER | undefined;
      if (!hit) throw new ApiError("Barcode not found", 404);
      return [{ variant: { ...hit, id: hit.variant_id }, product: { id: hit.product_id, title: hit.title, slug: "", image_url: null } }];
    }
    if (pathname === "/api/admin/receipts/r-1/lines") {
      const { entry_id, ...line } = JSON.parse(String(init?.body)) as SavedLine & { entry_id: string };
      state.entryIds.push(entry_id);
      if (state.failSave) throw new Error("offline");
      const same = state.joins ? state.saved.findIndex((l) => l.variant_id === line.variant_id) : -1;
      if (same >= 0) {
        const before = state.saved[same]!.quantity;
        state.saved[same]!.quantity += line.quantity;
        return { id: `l-${same}`, quantity: before + line.quantity, previous_quantity: before, unit_cost: state.saved[same]!.unit_cost ?? null };
      }
      state.saved.push(line);
      return state.joins ? { id: `l-${state.saved.length - 1}`, quantity: line.quantity, previous_quantity: null } : { id: `l-${state.saved.length - 1}` };
    }
    const updated = /^\/api\/admin\/receipts\/r-1\/lines\/l-(\d+)$/.exec(pathname);
    if (updated) {
      if (state.holdUpdate) await state.holdUpdate;
      if (state.failUpdate) throw new Error("offline");
      if (init?.method === "DELETE") state.saved.splice(Number(updated[1]), 1);
      else Object.assign(state.saved[Number(updated[1])]!, JSON.parse(String(init?.body)));
      return { success: true };
    }
    if (pathname === "/api/admin/receipts/r-1/post") {
      Object.assign(state.receipt, { status: "posted", posted_at: "2026-12-22T16:15:00Z", posted_by_name: "Nigar" });
      return { success: true };
    }
    if (pathname === "/api/admin/receipts/r-1/reverse") {
      Object.assign(state.receipt, { status: "reversed", copy: null, reversal_reason: JSON.parse(String(init?.body)).reason });
      return { success: true };
    }
    if (pathname === "/api/admin/receipts/r-1/copy") return { id: "r-2", receipt_number: "GR-2026-0006", created: true };
    if (pathname === "/api/admin/products") {
      if (state.productError) throw state.productError;
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      state.products.push(body);
      return { id: "p-new" };
    }
    if (pathname === "/api/admin/products/p-new/variants") {
      if (state.failVariants) throw new Error("offline");
      return { variants: [{ id: "v-new", sku: null, price: state.products.at(-1)!.price, is_default: true }] };
    }
    if (pathname === "/api/admin/suppliers" && init?.method === "POST") return { id: "s-new", ...JSON.parse(String(init.body)) };
    if (pathname === "/api/admin/suppliers") {
      if (state.suppliers instanceof Error) throw state.suppliers;
      return state.suppliers;
    }
    if (pathname === "/api/admin/receipts/r-1" && init?.method === "PATCH") {
      Object.assign(state.receipt, JSON.parse(String(init.body)));
      return {};
    }
    if (pathname === "/api/admin/receipts/r-1") {
      if (state.failRead) throw new Error("offline");
      return {
        ...state.receipt,
        lines: state.saved.map((l, i) => ({
          id: `l-${i}`, variant_id: l.variant_id, sku: l.variant_id, product_title: `Line ${l.variant_id}`, quantity: l.quantity,
          sort_order: l.sort_order, unit_cost: l.unit_cost ?? null, total_cost: null,
          ...state.lineFields[l.variant_id],
        })),
      };
    }
    throw new Error(`unexpected request ${url}`);
  });
  return { state, adminJson };
}
