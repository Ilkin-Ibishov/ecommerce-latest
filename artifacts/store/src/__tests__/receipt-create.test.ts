// @vitest-environment jsdom
// A product and a supplier created without leaving the receipt: docs/archive/design-notes/goods-receipt-large-invoices.md.
// "AC n" is an acceptance criterion of the technical document.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import type { Permission } from "@workspace/common";
import { ApiError } from "@/lib/api-client";
import { CODES, receiptApi } from "./helpers/receipt-api";

const mocks = vi.hoisted(() => ({
  adminJson: vi.fn(), permissions: null as readonly string[] | null,
  categories: { data: [] as unknown[] | null, error: null as unknown },
}));
vi.mock("@/lib/admin-fetch", async () => {
  const { ApiError: AdminApiError } = await import("@/lib/api-client");
  return { adminJson: mocks.adminJson, AdminApiError };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/queries/admin-reads", () => ({ selectCategoryOptions: async () => mocks.categories }));
// The Azerbaijani texts themselves: a placeholder that is not filled shows up as "{…}".
vi.mock("@/lib/i18n/context", async () => {
  const { default: az } = await import("@/lib/i18n/messages/az");
  const t = (key: string) => {
    const text = key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], az);
    return typeof text === "string" ? text : key;
  };
  return { useI18n: () => ({ t, locale: "az" }) };
});
vi.mock("@/lib/hooks/useAdminRole", async () => {
  const { adminRoleFor } = await import("./helpers/admin-role");
  return { useAdminRole: () => (mocks.permissions ? adminRoleFor("staff", { permissions: mocks.permissions as readonly Permission[] }) : adminRoleFor("admin")) };
});
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children),
  useLocation: () => ["/admin/receipts/r-1", vi.fn()],
  useRoute: () => [true, { id: "r-1" }],
}));

import ReceiptDetailPage from "@/pages/admin/ReceiptDetailPage";
import { NewReceiptModal } from "@/components/admin/NewReceiptModal";

const category = (id: string, title: string, over: Record<string, unknown> = {}) =>
  ({ id, slug: id, parent_id: null, position: 0, category_translations: [{ lang_code: "az", title }], ...over });
let api = receiptApi();
const box = () => screen.getByRole<HTMLInputElement>("combobox", { name: "Barkod, kod və ya ad..." });
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const enter = () => fireEvent.submit(box().closest("form")!);
const open = async () => {
  render(React.createElement(ReceiptDetailPage, {}));
  await screen.findByText("GR-1");
};
/** The code is entered, not found, and stays as a red line; then the dialog. */
const scanUnknown = async (quantity = "1", cost = "") => {
  type(screen.getByLabelText("Miqdar"), quantity);
  type(screen.getByLabelText("Vahid qiymət"), cost);
  type(box(), CODES.unknown);
  enter();
  fireEvent.click(await screen.findByRole("button", { name: "Məhsul yarat" }));
  return screen.findByRole("dialog");
};
const field = (dialog: HTMLElement, name: string) => within(dialog).getByLabelText<HTMLInputElement>(name);
const values = (dialog: HTMLElement) =>
  Object.fromEntries(["Ad", "Barkod", "Kateqoriya", "Satış qiyməti", "Qaimə qiyməti", "Miqdar"].map((n) => [n, field(dialog, n).value]));
const fill = async (dialog: HTMLElement, over: Record<string, string> = {}) => {
  await within(dialog).findByRole("option", { name: "Suvenir" });
  for (const [name, value] of Object.entries({ Ad: "Vaza QA", Kateqoriya: "c-1", "Satış qiyməti": "42", "Qaimə qiyməti": "15.5", ...over })) type(field(dialog, name), value);
};
const save = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole("button", { name: "Yarat və əlavə et" }));

beforeEach(() => {
  api = receiptApi();
  mocks.adminJson.mockReset().mockImplementation(api.adminJson);
  mocks.permissions = null;
  mocks.categories = { data: [category("c-1", "Suvenir"), category("c-2", "Saat"), category("c-3", "Kişi", { parent_id: "c-2" })], error: null };
});
afterEach(async () => {
  await waitFor(() => expect(screen.queryByText(/sətir əlavə olunur/)).toBeNull());
  cleanup();
});

describe("a new product", () => {
  it("AC 1: a name that is not found opens the dialog with the name", async () => {
    await open();
    type(screen.getByLabelText("Miqdar"), "5");
    type(box(), "Vaza QA");
    fireEvent.click(await screen.findByRole("button", { name: "Məhsul yarat" }));
    const dialog = await screen.findByRole("dialog");
    expect(values(dialog)).toEqual({ Ad: "Vaza QA", Barkod: "", Kateqoriya: "", "Satış qiyməti": "", "Qaimə qiyməti": "", Miqdar: "5" });
    expect((await within(dialog).findAllByRole("option")).map((o) => o.textContent)).toEqual(["Kateqoriya seçin.", "Suvenir", "Saat", "Saat > Kişi"]);
  });

  it("with a quantity of 0 it says so and does not open", async () => {
    await open();
    type(screen.getByLabelText("Miqdar"), "0");
    type(box(), "Vaza QA");
    fireEvent.click(await screen.findByRole("button", { name: "Məhsul yarat" }));
    expect(screen.getByText("Miqdar 0-dan böyük tam ədəd olmalıdır")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("AC 2, 3: a scanned code comes with its numbers; saving makes the product and its line, and the red line goes", async () => {
    await open();
    const dialog = await scanUnknown("3", "15.5");
    expect(values(dialog)).toMatchObject({ Ad: "", Barkod: CODES.unknown, "Qaimə qiyməti": "15.5", Miqdar: "3" });
    await fill(dialog);
    save(dialog);
    await waitFor(() => expect(api.state.saved).toEqual([{ variant_id: "v-new", quantity: 3, unit_cost: 15.5, sort_order: 1 }]));
    expect(api.state.products).toEqual([expect.objectContaining({ barcode: CODES.unknown, price: 42, stock: 0, cost_price: 15.5, category_ids: ["c-1"] })]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(`"${CODES.unknown}" tapılmadı`)).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(box()));
  });

  it("after a typed name the box is empty again", async () => {
    await open();
    type(box(), "Vaza QA");
    fireEvent.click(await screen.findByRole("button", { name: "Məhsul yarat" }));
    const dialog = await screen.findByRole("dialog");
    await fill(dialog);
    save(dialog);
    await waitFor(() => expect(api.state.saved).toHaveLength(1));
    expect(box().value).toBe("");
    expect(screen.queryByRole("button", { name: "Məhsul yarat" })).toBeNull();
  });

  it("asks for what is missing, puts the focus there and sends nothing", async () => {
    await open();
    const dialog = await scanUnknown();
    await within(dialog).findByRole("option", { name: "Suvenir" });
    save(dialog);
    expect(within(dialog).getByText("Məhsulun adını yazın.")).toBeTruthy();
    expect(within(dialog).getAllByText("Kateqoriya seçin.")).toHaveLength(2);
    expect(within(dialog).getByText("Qiymət 0-dan böyük olmalıdır.")).toBeTruthy();
    expect(document.activeElement).toBe(field(dialog, "Ad"));
    expect(api.state.calls).not.toContain("POST /api/admin/products");
  });

  it("AC 4: a cost of 0 asks for the tick", async () => {
    await open();
    const dialog = await scanUnknown();
    expect(within(dialog).queryByLabelText("Pulsuz")).toBeNull();
    await fill(dialog, { "Qaimə qiyməti": "0" });
    save(dialog);
    expect(within(dialog).getByText("Alış qiyməti 0-dırsa, “Pulsuz” qeyd edin.")).toBeTruthy();
    fireEvent.click(within(dialog).getByLabelText("Pulsuz"));
    save(dialog);
    await waitFor(() => expect(api.state.products).toEqual([expect.objectContaining({ cost_price: 0, cost_is_free: true })]));
  });

  it("a cost above the sale price warns and does not stop", async () => {
    await open();
    const dialog = await scanUnknown();
    await fill(dialog, { "Qaimə qiyməti": "1550" });
    expect(within(dialog).getByText("Satış qiymətindən yüksəkdir (42.00 AZN)")).toBeTruthy();
    save(dialog);
    await waitFor(() => expect(api.state.saved).toHaveLength(1));
  });

  it.each([
    ["products_slug_key", "Bu adda məhsul artıq var. Adı dəyişin və ya onu axtarışla tapın."],
    ["variant_barcodes_store_barcode_key", "Bu barkod artıq bu mağazada başqa məhsula təyin edilib."],
  ])("AC 5: %s keeps the dialog and what was typed", async (code, message) => {
    await open();
    const dialog = await scanUnknown("2");
    await fill(dialog);
    api.state.productError = new ApiError("conflict", 409, { code });
    save(dialog);
    expect(await within(dialog).findByText(message)).toBeTruthy();
    expect(values(dialog)).toMatchObject({ Ad: "Vaza QA", Barkod: CODES.unknown, Miqdar: "2" });
    expect(api.state.saved).toEqual([]);
    api.state.productError = null;
    save(dialog);
    await waitFor(() => expect(api.state.saved).toHaveLength(1));
  });

  it("AC 6: without products.manage there is only the text", async () => {
    mocks.permissions = ["stock.view", "stock.manage", "counter.view", "money.view"];
    await open();
    type(box(), CODES.unknown);
    enter();
    expect(await screen.findByText(`"${CODES.unknown}" tapılmadı`)).toBeTruthy();
    type(box(), "Vaza QA");
    expect(await screen.findByText('"Vaza QA" tapılmadı')).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Məhsul yarat" })).toBeNull();
  });

  it("AC 7: when only the line failed, a repeat adds it and makes no second product", async () => {
    await open();
    const dialog = await scanUnknown("2");
    await fill(dialog);
    api.state.failSave = true;
    save(dialog);
    expect(await screen.findByText('"Vaza QA" əlavə olunmadı')).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Məhsul yarat" })).toBeNull();
    api.state.failSave = false;
    fireEvent.click(screen.getByRole("button", { name: "Yenidən cəhd et" }));
    await waitFor(() => expect(api.state.saved).toMatchObject([{ variant_id: "v-new", quantity: 2, unit_cost: 15.5 }]));
    expect(api.state.products).toHaveLength(1);
    expect(new Set(api.state.entryIds).size).toBe(1);
  });

  it("when the product was made but could not be read, the next press only reads it", async () => {
    await open();
    const dialog = await scanUnknown();
    await fill(dialog);
    api.state.failVariants = true;
    save(dialog);
    expect(await within(dialog).findByText('"Vaza QA" əlavə olunmadı')).toBeTruthy();
    api.state.failVariants = false;
    save(dialog);
    await waitFor(() => expect(api.state.saved).toHaveLength(1));
    expect(api.state.products).toHaveLength(1);
  });

  it("closing it leaves the red line as it was; Enter in the barcode field sends nothing", async () => {
    await open();
    const dialog = await scanUnknown();
    await fill(dialog);
    expect(fireEvent.keyDown(field(dialog, "Barkod"), { key: "Enter" })).toBe(false);
    fireEvent.click(within(dialog).getAllByRole("button", { name: "Bağla" })[0]!);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText(`"${CODES.unknown}" tapılmadı`)).toBeTruthy();
    expect(api.state.products).toEqual([]);
  });

  it("the only category is chosen by itself; categories that did not load are said so", async () => {
    mocks.categories = { data: [category("c-1", "Suvenir")], error: null };
    await open();
    const dialog = await scanUnknown();
    await waitFor(() => expect(field(dialog, "Kateqoriya").value).toBe("c-1"));
    cleanup();
    api = receiptApi();
    mocks.adminJson.mockImplementation(api.adminJson);
    mocks.categories = { data: null, error: { message: "offline" } };
    await open();
    expect(await within(await scanUnknown()).findByText("Məhsul məlumatları yüklənə bilmədi")).toBeTruthy();
  });
});

describe("a new supplier", () => {
  const supplier = () => screen.getByLabelText<HTMLSelectElement>(/^Təchizatçı/);
  const create = async (active = true) => {
    fireEvent.click(screen.getByRole("button", { name: "Yeni təchizatçı" }));
    const dialog = await screen.findByRole("dialog", { name: "Yeni təchizatçı" });
    type(within(dialog).getByLabelText(/^Ad/), "Xəzər MMC");
    if (!active) fireEvent.click(within(dialog).getByLabelText("Aktiv"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Saxla" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Yeni təchizatçı" })).toBeNull());
  };
  const form = async () => {
    render(React.createElement(NewReceiptModal, { open: true, seesCost: true, onClose: vi.fn(), onCreated: vi.fn() }));
    await screen.findByRole("option", { name: "Baku Gift" });
  };

  it("AC 8: is chosen in the new receipt form, and what was typed stays", async () => {
    await form();
    type(screen.getByLabelText("Qaimə №"), "INV-7");
    type(screen.getByLabelText("Qeydlər"), "arxa qapı");
    await create();
    expect(supplier().selectedOptions[0]!.textContent).toBe("Xəzər MMC");
    expect(screen.getByLabelText<HTMLInputElement>("Qaimə №").value).toBe("INV-7");
    expect(screen.getByLabelText<HTMLTextAreaElement>("Qeydlər").value).toBe("arxa qapı");
  });

  it("saved as not active it is not chosen", async () => {
    await form();
    await create(false);
    expect(supplier().value).toBe("");
    expect(screen.queryByRole("option", { name: "Xəzər MMC" })).toBeNull();
  });

  it("AC 9: the same in a draft's header editor", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Redaktə et" }));
    await screen.findByRole("option", { name: "Aroma" });
    await create();
    expect(supplier().value).toBe("s-new");
    fireEvent.click(screen.getByRole("button", { name: "Saxla" }));
    await waitFor(() => expect(api.state.receipt.supplier_id).toBe("s-new"));
  });
});
