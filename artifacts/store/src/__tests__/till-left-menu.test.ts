// @vitest-environment jsdom
// TILL-1 the till's left menu and its lists on the real page with the Azerbaijani texts (docs/tasks/till-1-left-menu.md).
// AC numbers: the spec's acceptance criteria. The rows themselves come from the server: supabase/tests/counter_catalog.test.sql.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { fireEvent, waitFor, screen, cleanup, within } from "@testing-library/react";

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
vi.mock("@/lib/hooks/useAdminRole", async () => {
  const { access } = await import("./helpers/till-favorites-api");
  return { useAdminRole: () => ({ can: (key: string) => access.keys.includes(key), allows: () => false }) };
});
vi.mock("@/lib/i18n/context", async () => {
  const az = (await import("@/lib/i18n/messages/az")).default as unknown as Record<string, unknown>;
  const t = (key: string) =>
    String(key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], az) ?? key);
  return { useI18n: () => ({ t, locale: "az" }) };
});
import { api } from "./helpers/till-favorites-api";
import { EDITOR, FIVE, SELLER, box, cart, open, section, tap, tapFavorite } from "./helpers/till-favorites-page";

afterEach(cleanup);

/** The rail; the strip for smaller screens draws the same entries. */
const menu = async () => within((await screen.findAllByRole("group", { name: "Məhsul siyahıları" }))[0]);
const entries = async () => (await menu()).getAllByRole("button").map((b) => b.textContent);
const choose = async (name: string) => tap((await menu()).getByRole("button", { name }));
const list = (name: string) => screen.findByRole("region", { name });
const rows = async (name: string) => within(await list(name)).getAllByRole("button").filter((b) => b.getAttribute("aria-label") !== "Siyahını bağla").map((b) => b.textContent);

describe("the till's left menu (TILL-1)", () => {
  it("AC-1: no list is open on arrival; the favourites sit in the empty receipt until the first line", async () => {
    open(FIVE);
    await menu();
    expect(screen.queryByRole("region", { name: "Saatlar" })).toBeNull();
    expect(await section()).toBeTruthy();
    await tapFavorite(/Şam, vanil/);
    await waitFor(() => expect(cart()).toHaveLength(1));
    expect(screen.queryByRole("region", { name: "Favoritlər" })).toBeNull();
  });

  it("AC-2: favourites first, then the categories with something to sell, then the products without one", async () => {
    open(FIVE);
    api.categories.push({ id: "cat-bos", title: "Boş", products: [] });
    expect(await entries()).toEqual(["Favoritlər", "Saatlar", "Şam və ətir", "Kateqoriyasız"]);
  });

  it("AC-2: a store with no favourites and no categories has no menu, and the till sells as before", async () => {
    open([], SELLER, () => { api.categories = []; api.shop = { sam: api.shop.sam } as typeof api.shop; });
    fireEvent.change(box(), { target: { value: "sam" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(cart()).toHaveLength(1));
    expect(screen.queryByRole("group", { name: "Məhsul siyahıları" })).toBeNull();
  });

  it("AC-3: a category lists its products with quantity or variants and price; the list is read fresh when it opens", async () => {
    open(FIVE);
    await menu();
    await waitFor(() => expect(api.catalogReads).toBe(1)); // once on arrival
    await choose("Şam və ətir");
    expect(await rows("Şam və ətir")).toEqual(["Şam, lavanda5 mövcud12.00 AZN", "Şam, vanil24 mövcud10.00 AZN"]);
    await choose("Saatlar");
    expect(await rows("Saatlar")).toEqual(["Qol saatı2 variant139.00–145.00 AZN"]);
    await waitFor(() => expect(api.catalogReads).toBe(3)); // and once more for each list opened
    await choose("Kateqoriyasız");
    expect(await rows("Kateqoriyasız")).toEqual(["Açıqca9 mövcud1.50 AZN", "Hədiyyə kağızı9 mövcud2.00 AZN", "Sabun0 mövcud18.00 AZN"]);
    expect(screen.getByText("0 mövcud").className).toContain("text-destructive");
  });

  it("AC-4: a choice adds the product as a scan would and closes the list; the total stays in view", async () => {
    open(FIVE);
    await choose("Şam və ətir");
    expect(screen.getByRole("region", { name: "Çek" })).toBeTruthy();
    tap(within(await list("Şam və ətir")).getByRole("button", { name: /lavanda/ }));
    await waitFor(() => expect(cart()).toHaveLength(1));
    expect(screen.queryByRole("region", { name: "Şam və ətir" })).toBeNull();
    expect(api.lookups).toEqual(["product_id=lavanda"]);
    await waitFor(() => expect(document.activeElement).toBe(box()));
  });

  it("AC-4: a product with variants asks which one first", async () => {
    open(FIVE);
    await choose("Saatlar");
    tap(within(await list("Saatlar")).getByRole("button", { name: /Qol saatı/ }));
    expect(await screen.findByRole("dialog", { name: "Hansı variant?" })).toBeTruthy();
    expect(cart()).toEqual([]);
  });

  it("AC-5: the X, Esc and the same entry each close the list, and the scan box has the focus after each", async () => {
    open(FIVE);
    await choose("Saatlar");
    tap(within(await list("Saatlar")).getByRole("button", { name: "Siyahını bağla" }));
    expect(screen.queryByRole("region", { name: "Saatlar" })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(box()));

    await choose("Saatlar");
    await list("Saatlar");
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Saatlar" })).toBeNull();
    fireEvent.change(box(), { target: { value: "kagiz" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(cart()).toHaveLength(1));

    await choose("Saatlar");
    await list("Saatlar");
    await choose("Saatlar");
    expect(screen.queryByRole("region", { name: "Saatlar" })).toBeNull();
    expect(document.activeElement).toBe(box());
    fireEvent.change(box(), { target: { value: "sam" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(cart()).toHaveLength(2));
  });

  it("AC-5: typing or a scan closes an open list", async () => {
    open(FIVE);
    await choose("Saatlar");
    await list("Saatlar");
    fireEvent.change(box(), { target: { value: "9" } });
    expect(screen.queryByRole("region", { name: "Saatlar" })).toBeNull();
  });

  it("the favourites list keeps the shop's order and offers the edit button to whoever may change it", async () => {
    open(FIVE);
    await choose("Favoritlər");
    expect(await rows("Favoritlər")).toEqual(["Düzəlt", "Şam, vanil24 mövcud10.00 AZN", "Hədiyyə kağızı9 mövcud2.00 AZN",
      "Qol saatı2 variant139.00–145.00 AZN", "Açıqca9 mövcud1.50 AZN", "Sabun0 mövcud18.00 AZN"]);
    cleanup();
    open(FIVE, SELLER);
    await choose("Favoritlər");
    expect((await rows("Favoritlər"))[0]).toBe("Şam, vanil24 mövcud10.00 AZN");
  });

  it("when the catalogue does not load, the favourites still form the menu and a scan still works", async () => {
    open(FIVE, EDITOR, () => api.fails.add("catalog"));
    expect(await entries()).toEqual(["Favoritlər"]);
    fireEvent.change(box(), { target: { value: "sam" } });
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(cart()).toHaveLength(1));
  });
});
