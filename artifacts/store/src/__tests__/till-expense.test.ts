// @vitest-environment jsdom
// #613 a cash expense from the till, on the real page with the Azerbaijani texts: who sees the button, what the dialog
// sends, that the cart stays, and the cash box message when the till period is not started.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { fireEvent, waitFor, screen, cleanup, within, render } from "@testing-library/react";

const shop = vi.hoisted(() => ({
  keys: [] as string[],
  posts: [] as Record<string, unknown>[],
  boxStarted: true,
  failOnce: false,
}));

vi.mock("@/lib/admin-fetch", () => {
  class AdminApiError extends Error {
    status: number; code?: string;
    constructor(m: string, status: number, body?: { code?: string }) { super(m); this.status = status; this.code = body?.code; }
  }
  const adminJson = vi.fn(async (url: string, init: { method?: string; body?: string } = {}) => {
    const { pathname } = new URL(url, "http://x");
    if (pathname.endsWith("/admin/cash/people")) {
      return { items: [{ id: "u-other", full_name: "Aysel", role: "staff" }, { id: "u-me", full_name: "Nigar", role: "staff" }] };
    }
    if (pathname.endsWith("/admin/expenses") && init.method === "POST") {
      shop.posts.push(JSON.parse(init.body!));
      if (shop.failOnce) { shop.failOnce = false; throw new Error("network"); }
      if (!shop.boxStarted) throw new AdminApiError("box", 409, { code: "ST121" });
      return { id: "e-1" };
    }
    if (pathname.endsWith("/counter/lookup")) {
      const q = new URLSearchParams(JSON.parse(init.body!)).get("q");
      return { items: q === "sam" ? [{ variant_id: "sam-1", product_id: "sam", sku: "sam-1", title: "Şam", options: [], price: 10,
        on_hand: 5, available: 5, image: null, reserved_quantity: 0, pack_quantity: 1, reservations: [], box_parts: null }] : [] };
    }
    return { items: [] };
  });
  const adminFetch = vi.fn(async (url: string, init?: { method?: string; body?: string }) =>
    new Response(JSON.stringify(await adminJson(url, init)), { status: 200 }));
  return { adminFetch, adminJson, AdminApiError };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/api-client", () => ({ apiFetch: vi.fn(async () => new Response("{}", { status: 500 })), ApiError: class extends Error {} }));
vi.mock("wouter", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => React.createElement("a", { href }, children),
  useLocation: () => ["/admin/counter", vi.fn()],
  useSearch: () => "",
}));
vi.mock("@/lib/hooks/useAdminRole", () => ({
  useAdminRole: () => ({
    userId: "u-me",
    can: (key: string) => shop.keys.includes(key),
    allows: (spec: string) => spec.split("|").some((k) => shop.keys.includes(k)),
  }),
}));
vi.mock("@/lib/i18n/context", async () => {
  const az = (await import("@/lib/i18n/messages/az")).default as unknown as Record<string, unknown>;
  const t = (key: string) =>
    String(key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], az) ?? key);
  return { useI18n: () => ({ t, locale: "az" }) };
});
import CounterPage from "@/pages/admin/CounterPage";
import { bakuToday } from "@/components/admin/money/money-api";

afterEach(() => { cleanup(); Object.assign(shop, { posts: [], boxStarted: true, failOnce: false }); });

const open = (keys: string[]) => { shop.keys = keys; render(React.createElement(CounterPage)); };
const button = () => screen.queryByRole("button", { name: "Kassadan xərc" });
const openDialog = async () => {
  fireEvent.click(button()!);
  return within(await screen.findByRole("dialog", { name: "Kassadan xərc" }));
};
const field = (d: ReturnType<typeof within>, label: string) => d.getByLabelText(new RegExp(`^${label}\\*?$`));
const fill = async (d: ReturnType<typeof within>) => {
  fireEvent.change(field(d, "Məbləğ \\(AZN\\)"), { target: { value: "15" } });
  fireEvent.change(field(d, "Növ"), { target: { value: "courier" } });
  fireEvent.change(field(d, "Qeyd"), { target: { value: "kuryerə" } });
  await waitFor(() => expect((field(d, "Kim götürdü") as HTMLSelectElement).value).toBe("u-me"));
};
const save = (d: ReturnType<typeof within>) => d.getByRole("button", { name: "Xərci saxla" }) as HTMLButtonElement;

describe("a cash expense from the till", () => {
  it("only a person who may record one sees the button", () => {
    open(["counter.view"]);
    expect(button()).toBeNull();
    cleanup();
    open(["counter.view", "money.out"]);
    expect(button()).toBeTruthy();
  });

  it("opens on the amount, offers the 10 reasons in order, and picks the signed-in seller", async () => {
    open(["counter.view", "counter.manage"]);
    const d = await openDialog();
    await waitFor(() => expect(document.activeElement).toBe(field(d, "Məbləğ \\(AZN\\)")));
    const reasons = Array.from((field(d, "Növ") as HTMLSelectElement).options).slice(1).map((o) => o.textContent);
    expect(reasons).toEqual(["Kirayə", "Kommunal", "Ofis xərci", "Maaş", "Maaş avansı", "Kuryer", "Nəqliyyat", "Reklam", "Vergi", "Digər"]);
    expect(d.queryByLabelText(/^(Haradan ödənib|Gün)\*?$/)).toBeNull();
    await waitFor(() => expect((field(d, "Kim götürdü") as HTMLSelectElement).value).toBe("u-me"));
  });

  it("saves one cash expense for today, closes, says so, and keeps the cart", async () => {
    open(["counter.view", "counter.manage"]);
    const search = screen.getByRole<HTMLInputElement>("textbox", { name: "Barkod və ya məhsul adı" });
    fireEvent.change(search, { target: { value: "sam" } });
    fireEvent.keyDown(search, { key: "Enter" });
    await waitFor(() => expect(screen.queryAllByLabelText("Miqdar")).toHaveLength(1));
    const d = await openDialog();
    await fill(d);
    expect(save(d).disabled).toBe(false);
    fireEvent.click(save(d));
    fireEvent.click(save(d)); // a double tap: the button is busy after the first
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(shop.posts).toHaveLength(1);
    expect(shop.posts[0]).toMatchObject({ category: "courier", amount: 15, paid_from: "cash", spent_on: bakuToday(),
      note: "kuryerə", person_id: "u-me" });
    expect(screen.getByText("Xərc saxlandı.")).toBeTruthy();
    expect(screen.queryAllByLabelText("Miqdar")).toHaveLength(1);
  });

  it("resends with the same key after a lost answer", async () => {
    open(["counter.view", "counter.manage"]);
    const d = await openDialog();
    await fill(d);
    shop.failOnce = true;
    fireEvent.click(save(d));
    await waitFor(() => expect(shop.posts).toHaveLength(1));
    await waitFor(() => expect(save(d).disabled).toBe(false));
    fireEvent.click(save(d));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(shop.posts[1].client_key).toBe(shop.posts[0].client_key);
  });

  it("shows the cash box message in the dialog when the till period is not started", async () => {
    shop.boxStarted = false;
    open(["counter.view", "counter.manage"]);
    const d = await openDialog();
    await fill(d);
    fireEvent.click(save(d));
    expect(await d.findByText("Kassa bu addıma hazır deyil. Səhifəni yeniləyin.")).toBeTruthy();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.queryByText("Xərc saxlandı.")).toBeNull();
  });
});
