// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  rows: [] as unknown[],
  adminJson: vi.fn(),
}));

vi.mock("@/lib/admin-fetch", () => ({ adminJson: mocks.adminJson }));
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor("admin") }; });
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context", async () => {
  const { default: messages } = await import("@/lib/i18n/messages");
  const lookup = (obj: unknown, key: string): string => {
    let cur: unknown = obj;
    for (const part of key.split(".")) {
      if (cur && typeof cur === "object" && part in cur) cur = (cur as Record<string, unknown>)[part];
      else return key;
    }
    return typeof cur === "string" ? cur : key;
  };
  return { useI18n: () => ({ t: (k: string) => lookup(messages.en, k), locale: "en" }) };
});
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: () => ({
      select: () => ({
        order: async () => ({ data: mocks.rows, error: null }),
      }),
    }),
  }),
}));

import AdminCategoriesPage from "@/pages/admin/CategoriesPage";

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

const ROWS = [
  { id: "cat-root", slug: "electronics", icon_url: null, parent_id: null, is_active: true, position: 1,
    category_translations: [{ lang_code: "az", title: "Electronics" }], product_categories: [{ count: 4 }] },
  { id: "cat-sub", slug: "phones", icon_url: null, parent_id: "cat-root", is_active: true, position: 0,
    category_translations: [{ lang_code: "az", title: "Phones" }], product_categories: [{ count: 2 }] },
  { id: "cat-home", slug: "home", icon_url: null, parent_id: null, is_active: false, position: 0,
    category_translations: [{ lang_code: "az", title: "Home" }, { lang_code: "ru", title: "Дом" }, { lang_code: "en", title: "Home" }],
    product_categories: [{ count: 0 }] },
];

describe("CAT-012 / S12c UI: category delete moves products, order and status", () => {
  it("deletes a category with products only after a target is picked, and sends it", async () => {
    mocks.rows = ROWS;
    mocks.adminJson.mockResolvedValue({ success: true });
    render(React.createElement(AdminCategoriesPage));
    await screen.findByText("Electronics");

    fireEvent.click(screen.getByRole("button", { name: "Delete Electronics" }));
    expect((await screen.findByText(/move to the top level/)).textContent).toContain("1 subcategory");
    expect(screen.getByText(/4 product\(s\) in it will move/)).toBeTruthy();
    const confirm = screen.getByRole("button", { name: "Delete" });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);

    const select = screen.getByLabelText("Move products to") as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(["Choose a category", "Home"]);
    fireEvent.change(select, { target: { value: "cat-home" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(mocks.adminJson).toHaveBeenCalledWith("/api/admin/categories/cat-root",
      { method: "DELETE", body: JSON.stringify({ move_to: "cat-home" }) }));
  });

  it("lists main categories by position, flags missing names, reorders the whole list and toggles status", async () => {
    mocks.rows = ROWS;
    mocks.adminJson.mockResolvedValue({ success: true });
    render(React.createElement(AdminCategoriesPage));
    await screen.findByText("Electronics");
    const names = screen.getAllByRole("row").slice(1).map((r) => r.querySelector("td")?.textContent ?? "");
    expect(names[0]).toContain("Home");
    expect(names[1]).toContain("Electronics");
    expect(names[1]).toContain("No name in: RU, EN");
    expect(names[0]).not.toContain("No name in");
    expect(screen.getByText("Hidden")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: 'Move "Electronics" up' }));
    await waitFor(() => expect(mocks.adminJson).toHaveBeenCalledWith("/api/admin/categories/reorder",
      { method: "PUT", body: JSON.stringify({ parent_id: null, ids: ["cat-root", "cat-home"] }) }));

    fireEvent.click(screen.getByRole("button", { name: 'Show "Home"' }));
    await waitFor(() => expect(mocks.adminJson).toHaveBeenCalledWith("/api/admin/categories/cat-home",
      { method: "PATCH", body: JSON.stringify({ slug: "home", is_active: true }) }));
  });
});
