// @vitest-environment jsdom
// Error prevention on a goods receipt: docs/archive/design-notes/goods-receipt-errors.md. "AC n" is an acceptance criterion of
// the technical document. What joins what is tested in the database and the API; here, what the page says.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import type { Permission } from "@workspace/common";
import { CODES, TOWER, receiptApi } from "./helpers/receipt-api";

const mocks = vi.hoisted(() => ({ adminJson: vi.fn(), toast: vi.fn(), permissions: null as readonly string[] | null }));
vi.mock("@/lib/admin-fetch", async () => {
  const { ApiError } = await import("@/lib/api-client");
  return { adminJson: mocks.adminJson, AdminApiError: ApiError };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/hooks/use-toast", () => ({ toast: mocks.toast }));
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

const SELLER = ["stock.view", "stock.manage", "counter.view", "counter.manage", "orders.view", "orders.manage", "reviews.moderate"];
let api = receiptApi();
const box = () => screen.getByRole<HTMLInputElement>("combobox");
const costOf = (variant: string) => screen.getByLabelText<HTMLInputElement>(new RegExp(`^(Vahid|Qaimə) qiyməti? Line ${variant}$`));
const post = () => screen.getByRole<HTMLButtonElement>("button", { name: "Qəbzi təsdiqlə" });
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const enter = () => fireEvent.submit(box().closest("form")!);
const row = (text: string | RegExp) => screen.getByText(text).closest("tr")!;
const line = (variant_id: string, quantity: number, unit_cost?: number) => ({ variant_id, quantity, unit_cost, sort_order: api.state.saved.length + 1 });
const open = async () => {
  render(React.createElement(ReceiptDetailPage, {}));
  await screen.findByText("GR-1");
};
const ask = async () => {
  fireEvent.click(post());
  return screen.findByRole("dialog");
};

beforeEach(() => {
  api = receiptApi();
  mocks.adminJson.mockImplementation(api.adminJson);
  mocks.toast.mockClear();
  mocks.permissions = null;
});
afterEach(async () => {
  await waitFor(() => expect(screen.queryByText(/sətir əlavə olunur/)).toBeNull());
  cleanup();
});

describe("the same product again", () => {
  it("AC 1, 6: says how the quantity grew, with the cost for money.view, until the next entry is typed", async () => {
    api.state.joins = true;
    api.state.saved.push(line("v-tower", 1, 15.5));
    await open();
    type(box(), CODES.tower);
    enter();
    expect(await screen.findByText(`"${TOWER.title}": miqdar 1 → 2 · 15.50 AZN`)).toBeTruthy();
    expect(api.state.saved).toHaveLength(1);
    type(box(), "4");
    expect(screen.queryByText(/miqdar 1 → 2/)).toBeNull();
  });

  it("AC 24: says nothing when the API is older and does not join", async () => {
    api.state.saved.push(line("v-tower", 1, 15.5));
    await open();
    type(box(), CODES.tower);
    enter();
    await waitFor(() => expect(api.state.saved).toHaveLength(2));
    await waitFor(() => expect(screen.queryByText(/sətir əlavə olunur/)).toBeNull());
    expect(screen.queryByText(/miqdar \d/)).toBeNull();
  });

  it("AC 7: a retry sends the id of the first try, another entry sends its own", async () => {
    await open();
    api.state.failSave = true;
    type(box(), CODES.tower);
    enter();
    const failed = (await screen.findByText(/əlavə olunmadı/)).closest("li")!;
    api.state.failSave = false;
    fireEvent.click(within(failed).getByRole("button", { name: "Yenidən cəhd et" }));
    await waitFor(() => expect(api.state.saved).toHaveLength(1));
    type(box(), CODES.candle);
    enter();
    await waitFor(() => expect(api.state.saved).toHaveLength(2));
    const [first, retry, other] = api.state.entryIds;
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(retry).toBe(first);
    expect(other).not.toBe(first);
  });
});

describe("hints on a line", () => {
  beforeEach(() => {
    api.state.saved.push(line("v-tower", 1), line("v-candle", 1, 42));
    api.state.lineFields = {
      "v-tower": { sale_price: 42, last_unit_cost: 15.5, last_cost_at: "2026-11-12T08:00:00Z" },
      "v-candle": { sale_price: 42, last_unit_cost: null, last_cost_at: null },
    };
  });

  it("AC 9: the last purchase stands under the cost field, and nothing where there is none", async () => {
    await open();
    expect(within(row("Line v-tower")).getByText("Son alış: 15.50 AZN, 12.11.2026")).toBeTruthy();
    expect(within(row("Line v-candle")).queryByText(/Son alış/)).toBeNull();
    const field = costOf("v-tower");
    expect(document.getElementById(field.getAttribute("aria-describedby")!)!.textContent).toContain("Son alış");
  });

  it("AC 11: the warning follows the typing, before the field is left; an equal price gives none", async () => {
    await open();
    expect(screen.queryByText(/Satış qiymətindən yüksəkdir/)).toBeNull(); // 42 at 42
    type(costOf("v-tower"), "1550");
    expect(within(row("Line v-tower")).getByText("Satış qiymətindən yüksəkdir (42.00 AZN)")).toBeTruthy();
    expect(api.state.calls.some((c) => c.startsWith("PATCH"))).toBe(false);
    type(costOf("v-tower"), "15.50");
    expect(screen.queryByText(/Satış qiymətindən yüksəkdir/)).toBeNull();
  });

  it("AC 13: a seller is warned by their own number, also after it is saved, and reads no last purchase", async () => {
    mocks.permissions = SELLER;
    for (const v of ["v-tower", "v-candle"]) api.state.lineFields[v] = { sale_price: 42, unit_cost: undefined };
    await open();
    type(costOf("v-tower"), "1550");
    fireEvent.blur(costOf("v-tower"));
    await waitFor(() => expect(api.state.saved[0]!.unit_cost).toBe(1550));
    await waitFor(() => expect(costOf("v-tower").value).toBe(""));
    expect(within(row("Line v-tower")).getByText("Satış qiymətindən yüksəkdir (42.00 AZN)")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Son alış|1550/);
    expect((await ask()).textContent).toContain("1 sətirdə qiymət satış qiymətindən yüksəkdir.");
  });
});

describe("the delete question", () => {
  const remove = (variant: string) => fireEvent.click(screen.getByRole("button", { name: `Sil Line ${variant}` }));

  it("AC 14: names the product, its quantity and its cost", async () => {
    api.state.saved.push(line("v-tower", 2, 15.5));
    await open();
    remove("v-tower");
    expect((await screen.findByRole("dialog")).textContent).toContain('"Line v-tower", 2 ədəd, 15.50 AZN silinsin?');
  });

  it("AC 14: without the cost for a seller", async () => {
    mocks.permissions = SELLER;
    api.state.saved.push(line("v-tower", 2, 15.5));
    api.state.lineFields = { "v-tower": { unit_cost: undefined } };
    await open();
    remove("v-tower");
    expect((await screen.findByRole("dialog")).textContent).toContain('"Line v-tower", 2 ədəd silinsin?');
  });
});

describe("the confirm question", () => {
  beforeEach(() => {
    api.state.saved.push(line("v-tower", 2, 15.5), line("v-candle", 1, 44.5));
    api.state.receipt.additional_costs = 10;
  });

  it("AC 15: names the supplier, the goods and the amount, and nothing else when all is well", async () => {
    await open();
    const dialog = await ask();
    for (const text of ["Baku Gift", "2 sətir, 3 ədəd", "85.50 AZN (əlavə xərc 10.00 AZN daxil)"]) {
      expect(within(dialog).getByText(text)).toBeTruthy();
    }
    expect(within(dialog).queryByRole("list")).toBeNull();
  });

  it("AC 15: shows a seller no amount", async () => {
    mocks.permissions = SELLER;
    api.state.receipt.additional_costs = undefined;
    api.state.lineFields = { "v-tower": { unit_cost: undefined }, "v-candle": { unit_cost: undefined } };
    await open();
    const dialog = await ask();
    expect(within(dialog).getByText("2 sətir, 3 ədəd")).toBeTruthy();
    expect(dialog.textContent).not.toMatch(/AZN|Məbləğ/);
  });

  it("AC 12, 16: warns of a high cost, text left in the box and lines not added, and still confirms", async () => {
    api.state.lineFields = { "v-candle": { sale_price: 42 } };
    await open();
    type(box(), CODES.unknown);
    enter();
    await screen.findByText(`"${CODES.unknown}" tapılmadı`);
    type(box(), "buket $&");
    const dialog = await ask();
    expect(within(dialog).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "1 sətirdə qiymət satış qiymətindən yüksəkdir.", 'Axtarış xanasında "buket $&" qalıb, qəbzə düşməyəcək.', "1 sətir əlavə olunmayıb.",
    ]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Təsdiq et" }));
    await waitFor(() => expect(api.state.receipt.status).toBe("posted"));
  });

  it("AC 17: waits for a cost that is still being saved and shows the amount with it", async () => {
    await open();
    let release!: () => void;
    api.state.holdUpdate = new Promise((r) => { release = r; });
    type(costOf("v-tower"), "20");
    fireEvent.blur(costOf("v-tower"));
    fireEvent.click(post());
    await waitFor(() => expect(post().disabled).toBe(true));
    expect(screen.queryByRole("dialog")).toBeNull();
    release();
    expect(within(await screen.findByRole("dialog")).getByText(/^94\.50 AZN/)).toBeTruthy();
  });

  it("does not ask when that cost was not saved", async () => {
    await open();
    api.state.failUpdate = true;
    type(costOf("v-tower"), "20");
    fireEvent.blur(costOf("v-tower"));
    fireEvent.click(post());
    expect(await screen.findByText("Əməliyyat alınmadı. Yenidən cəhd edin.")).toBeTruthy();
    await waitFor(() => expect(post().disabled).toBe(false));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("AC 18: counts a line that another person added meanwhile", async () => {
    await open();
    api.state.saved.push(line("v-blk", 4, 1));
    expect(within(await ask()).getByText("3 sətir, 7 ədəd")).toBeTruthy();
  });

  it("does not ask when the receipt cannot be read again, or has been confirmed by another person", async () => {
    await open();
    api.state.failRead = true;
    fireEvent.click(post());
    expect(await screen.findByText(/Siyahı yenilənmədi/)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    api.state.failRead = false;
    fireEvent.click(screen.getByRole("button", { name: "Yenidən cəhd et" }));
    await waitFor(() => expect(post().disabled).toBe(false));
    api.state.receipt.status = "posted";
    fireEvent.click(post());
    await waitFor(() => expect(screen.queryByRole("button", { name: "Qəbzi təsdiqlə" })).toBeNull());
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("after confirming", () => {
  it("AC 19: a message names the receipt and the units, and the header who confirmed and when", async () => {
    api.state.saved.push(line("v-tower", 3, 15.5));
    await open();
    expect(screen.queryByText("Təsdiqləyən")).toBeNull();
    fireEvent.click(within(await ask()).getByRole("button", { name: "Təsdiq et" }));
    expect(await screen.findByText("Nigar")).toBeTruthy();
    expect(screen.getByText("Təsdiqləyən").parentElement!.textContent).toMatch(/22\.12\.2026 \d{2}:15/);
    expect(mocks.toast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      description: "GR-1 təsdiqləndi: 1 sətir, 3 ədəd anbara əlavə olundu", variant: "success",
    }));
  });

  it("AC 20, 21: the final cost of each line shows only when the receipt has extra costs", async () => {
    api.state.saved.push(line("v-tower", 3, 15.5), line("v-candle", 5, 7));
    api.state.lineFields = { "v-tower": { landed_unit_cost: 17.4018 }, "v-candle": { landed_unit_cost: 7.8589 } };
    Object.assign(api.state.receipt, { status: "posted", additional_costs: 10 });
    await open();
    expect(screen.getByRole("columnheader", { name: "Yekun maya dəyəri" })).toBeTruthy();
    expect(within(row("Line v-tower")).getByText("17.40 AZN")).toBeTruthy();
    expect(within(row("Line v-candle")).getByText("7.86 AZN")).toBeTruthy();
    cleanup();
    api.state.receipt.additional_costs = 0;
    await open();
    expect(screen.queryByText("Yekun maya dəyəri")).toBeNull();
  });
});

describe("extra costs and the focus", () => {
  it("AC 22: extra costs show before the first line", async () => {
    api.state.receipt.additional_costs = 10;
    await open();
    expect(screen.getByText("Əlavə xərclər").parentElement!.textContent).toContain("10.00 AZN");
  });

  it("shows no summary on an empty receipt without extra costs", async () => {
    await open();
    expect(screen.queryByText(/^Məhsul \(/)).toBeNull();
  });

  it("AC 23: after Sil on a code that was not found the box has the focus", async () => {
    await open();
    type(box(), CODES.unknown);
    enter();
    await screen.findByText(`"${CODES.unknown}" tapılmadı`);
    const remove = screen.getByRole("button", { name: `Sil ${CODES.unknown}` });
    remove.focus();
    fireEvent.click(remove);
    expect(document.activeElement).toBe(box());
  });
});
