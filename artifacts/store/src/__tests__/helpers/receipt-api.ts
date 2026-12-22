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
    calls: [] as string[],
    failSave: false,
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
    const { pathname, searchParams } = new URL(url, "http://x");
    if (pathname === "/api/admin/counter/lookup") {
      const q = searchParams.get("q")!;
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
      if (state.failSave) throw new Error("offline");
      state.saved.push(JSON.parse(String(init?.body)) as SavedLine);
      return {};
    }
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
        })),
      };
    }
    throw new Error(`unexpected request ${url}`);
  });
  return { state, adminJson };
}
