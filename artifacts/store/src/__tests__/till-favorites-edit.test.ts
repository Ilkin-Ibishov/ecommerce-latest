// @vitest-environment jsdom
// #578 editing the till's favourites on the real page with the Azerbaijani texts. The section itself: till-favorites.test.ts.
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
import { FIVE, SELLER, box, names, open, openDialog, section } from "./helpers/till-favorites-page";

afterEach(cleanup);

describe("editing the favourites", () => {
  it("a seller has no edit button", async () => {
    open(FIVE, SELLER);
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

  it("finds products with the till's own search, and lists a product once whatever its variants", async () => {
    open(["sam"]);
    const dialog = await openDialog();
    api.lookups.length = 0;
    fireEvent.change(dialog.getByRole("searchbox"), { target: { value: "qol" } });
    expect(await dialog.findAllByRole("button", { name: /^Qol saatı/ })).toHaveLength(1); // two colours, one product
    expect(api.lookups).toEqual(["q=qol"]);
  });

  it("a scan right after opening cannot remove anything: focus is in the search, or on the dialog when the list is full", async () => {
    open(["sam", "saat"]);
    const dialog = await openDialog();
    await waitFor(() => expect(document.activeElement).toBe(dialog.getByRole("searchbox")));
    fireEvent.change(dialog.getByRole("searchbox"), { target: { value: "lavanda" } });
    fireEvent.click(await dialog.findByRole("button", { name: /Şam, lavanda/ }));
    await waitFor(() => expect(dialog.getAllByRole("listitem")).toHaveLength(3));
    expect(document.activeElement).toBe(dialog.getByRole("searchbox")); // ready for the next one
    cleanup();
    open(FIVE);
    await openDialog();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("dialog")));
  });
});
