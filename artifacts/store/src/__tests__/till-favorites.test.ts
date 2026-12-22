// @vitest-environment jsdom
// #578 the till's favourites on the real page with the Azerbaijani texts: a tap works as a scan, the next scan needs no
// click, and whoever manages products edits the list. AC numbers: the "Done when" list of the issue, in its order.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup, within } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ keys: [] as string[] }));
vi.mock("@/lib/admin-fetch", async () => {
  const { adminFetch, adminJson } = await import("./helpers/till-favorites-api");
  return { adminFetch, adminJson, AdminApiError: class extends Error {} };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/api-client", () => ({ apiFetch: vi.fn(async () => new Response("{}", { status: 500 })), ApiError: class extends Error {} }));
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children),
  useLocation: () => ["/admin/counter", vi.fn()],
  useSearch: () => "",
}));
vi.mock("@/lib/hooks/useAdminRole", () => ({
  useAdminRole: () => ({ can: (key: string) => mocks.keys.includes(key), allows: () => false }),
}));
vi.mock("@/lib/i18n/context", async () => {
  const az = (await import("@/lib/i18n/messages/az")).default as unknown as Record<string, unknown>;
  const t = (key: string) =>
    String(key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], az) ?? key);
  return { useI18n: () => ({ t, locale: "az" }) };
});
import CounterPage from "@/pages/admin/CounterPage";
import { api, resetApi, type ProductId } from "./helpers/till-favorites-api";

const FIVE: ProductId[] = ["sam", "kagiz", "saat", "aciqca", "sabun"];
const box = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Barkod və ya məhsul adı" });
const section = () => screen.findByRole("region", { name: "Favoritlər" });
const names = async () => within(await section()).getAllByRole("listitem").map((li) => li.textContent);
const cart = () => screen.queryAllByLabelText<HTMLInputElement>("Miqdar"); // one per line of the cart
// As a browser does it: the button takes focus on mousedown unless the page prevents it.
const tap = (el: HTMLElement) => {
  if (fireEvent.mouseDown(el)) el.focus();
  fireEvent.mouseUp(el);
  fireEvent.click(el);
};
const tapFavorite = async (name: RegExp) => tap(within(await section()).getByRole("button", { name }));
const open = (favorites: ProductId[], keys = ["counter.view", "counter.manage", "products.view", "products.manage"]) => {
  resetApi(favorites);
  mocks.keys = keys;
  render(React.createElement(CounterPage));
};
const openDialog = async () => {
  tap(await screen.findByRole("button", { name: "Favoritləri düzəlt" }));
  return within(await screen.findByRole("dialog", { name: "Favoritlər" }));
};

beforeEach(() => { resetApi([]); });
afterEach(cleanup);

describe("the favourites on the till", () => {
  it("AC-1: shows the list in its order, name and price only, with a range when the variants differ", async () => {
    open(FIVE);
    expect(await names()).toEqual(["Şam, vanil10.00 AZN", "Hədiyyə kağızı2.00 AZN", "Qol saatı139.00–145.00 AZN", "Açıqca1.50 AZN", "Sabun18.00 AZN"]);
    expect((await section()).querySelector("img")).toBeNull();
  });

  it("AC-2: a tap adds one unit at the price of that moment; a second tap raises the quantity", async () => {
    open(FIVE);
    await section();
    api.shop.sam.variants[0].price = 11; // changed after the page was opened
    await tapFavorite(/Şam, vanil/);
    await waitFor(() => expect(cart().map((i) => i.value)).toEqual(["1"]));
    expect(screen.getByRole("region", { name: "Çek" }).textContent).toContain("11.00");
    await tapFavorite(/Şam, vanil/);
    await waitFor(() => expect(cart().map((i) => i.value)).toEqual(["2"]));
    expect(api.lookups).toEqual(["product_id=sam", "product_id=sam"]);
  });

  it("AC-3, AC-4, AC-5: several variants ask which one, with their stock, and the scan box is ready after the choice", async () => {
    open(FIVE);
    await tapFavorite(/Qol saatı/);
    const picker = within(await screen.findByRole("dialog", { name: "Hansı variant?" }));
    expect(cart()).toEqual([]);
    expect(picker.getByText("0 mövcud")).toBeTruthy();
    tap(picker.getByRole("button", { name: /Qara/ }));
    await waitFor(() => expect(cart()).toHaveLength(1));
    await waitFor(() => expect(document.activeElement).toBe(box()));
  });

  it("AC-4: an item with no stock gives the cart's own warning", async () => {
    open(FIVE);
    await tapFavorite(/Sabun/);
    expect(await screen.findByText(/Sistemdə 0 ədəd var/)).toBeTruthy();
  });

  it("AC-5: a barcode scanned while the tap is still being answered is kept, and both go into the cart", async () => {
    open(FIVE);
    await section();
    let answer = () => {};
    api.slow = new Promise((done) => { answer = done; });
    const left = vi.fn(); // a phone would close and reopen its keyboard
    box().addEventListener("blur", left);
    await tapFavorite(/Şam, vanil/);
    expect(left).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(box());
    fireEvent.change(box(), { target: { value: "lavanda" } });
    answer();
    await waitFor(() => expect(cart()).toHaveLength(1));
    expect(box().value).toBe("lavanda");
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(cart()).toHaveLength(2));
  });

  it("AC-5: a tap takes focus back from a quantity field", async () => {
    open(FIVE);
    await tapFavorite(/Şam, vanil/);
    await waitFor(() => expect(cart()).toHaveLength(1));
    cart()[0].focus();
    await tapFavorite(/Hədiyyə/);
    expect(document.activeElement).toBe(box());
  });

  it("AC-7: a product deleted since the page was opened says so; a failed request is told apart", async () => {
    open(FIVE);
    await section();
    api.shop.sam.variants = [];
    await tapFavorite(/Şam, vanil/);
    expect(await screen.findByText("Tapılmadı")).toBeTruthy();
    api.fails.add("lookup");
    await tapFavorite(/Hədiyyə/);
    expect(await screen.findByText("Axtarış alınmadı — yenidən cəhd edin")).toBeTruthy();
    expect(cart()).toEqual([]);
  });

  it("AC-8: with an empty list a seller sees nothing new, and an editor one button", async () => {
    open([], ["counter.view", "counter.manage"]);
    await waitFor(() => expect(box()).toBeTruthy());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(/[Ff]avorit/)).toBeNull();
    cleanup();
    open([]);
    expect(await screen.findByRole("button", { name: "Favorit əlavə et" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Favoritlər" })).toBeNull();
  });

  it("AC-8: when the list does not load, nothing says it is empty and a scan still works", async () => {
    resetApi(FIVE);
    api.fails.add("list");
    mocks.keys = ["counter.view", "counter.manage", "products.manage"];
    render(React.createElement(CounterPage));
    fireEvent.change(box(), { target: { value: "sam" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(cart()).toHaveLength(1));
    expect(screen.queryByText(/[Ff]avorit/)).toBeNull();
  });
});

describe("editing the favourites", () => {
  it("a seller has no edit button", async () => {
    open(FIVE, ["counter.view", "counter.manage"]);
    await section();
    expect(screen.queryByRole("button", { name: "Favoritləri düzəlt" })).toBeNull();
  });

  it("AC-1, AC-6: at five the search gives way; one out, another in goes last, and the till shows it at once", async () => {
    open(FIVE);
    const dialog = await openDialog();
    expect(dialog.queryByRole("searchbox")).toBeNull();
    expect(dialog.getByText(/^5 məhsul seçilib/)).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Hədiyyə kağızı: siyahıdan çıxar" }));
    fireEvent.change(await dialog.findByRole("searchbox"), { target: { value: "şam" } });
    expect(await dialog.findByText("Siyahıdadır")).toBeTruthy(); // Şam, vanil cannot be added twice
    fireEvent.click(dialog.getByRole("button", { name: /Şam, lavanda/ }));
    await waitFor(() => expect(dialog.queryByRole("searchbox")).toBeNull());
    fireEvent.click(dialog.getByRole("button", { name: "Bağla" }));
    await waitFor(() => expect(document.activeElement).toBe(box())); // AC-5: ready for a scan
    expect(await names()).toEqual(["Şam, vanil10.00 AZN", "Qol saatı139.00–145.00 AZN", "Açıqca1.50 AZN", "Sabun18.00 AZN", "Şam, lavanda12.00 AZN"]);
  });

  it("a failed save says so and shows the list as the shop has it now", async () => {
    open(["sam", "saat"]);
    const dialog = await openDialog();
    api.favorites = ["sam"]; // someone else took the watch out meanwhile
    api.fails.add("save");
    fireEvent.click(dialog.getByRole("button", { name: "Şam, vanil: siyahıdan çıxar" }));
    expect(await dialog.findByText("Dəyişiklik saxlanmadı. Yenidən cəhd edin.")).toBeTruthy();
    expect(dialog.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Şam, vanil10.00 AZN"]);
  });

  it("a failed search is not 'nothing found'", async () => {
    open(["sam"]);
    const dialog = await openDialog();
    fireEvent.change(dialog.getByRole("searchbox"), { target: { value: "zzz" } });
    expect(await dialog.findByText("Tapılmadı")).toBeTruthy();
    api.fails.add("search");
    fireEvent.change(dialog.getByRole("searchbox"), { target: { value: "zzzz" } });
    expect(await dialog.findByText("Axtarış alınmadı — yenidən cəhd edin")).toBeTruthy();
    expect(dialog.queryByText("Tapılmadı")).toBeNull();
  });
});
