// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { pageOfCategory } from "@/pages/admin/categories/useRevealSavedCategory";
import { buildCategoryTree, type CategoryRow } from "@/pages/admin/categories/category-tree";

// #489 (alpha test D18): a new category showed in the admin list only after a reload. A new main category goes last
// (position max + 1) and the page shows 25 main categories, so with more of them, or with a search on, it was not on
// screen. After a save the list now opens where the saved category is.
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

const root = (n: number): CategoryRow => ({
  id: `cat-${n}`, slug: `main-${String(n).padStart(2, "0")}`, icon_url: null, parent_id: null, is_active: true, position: n,
  category_translations: [{ lang_code: "az", title: `Main ${n}` }], product_categories: [{ count: 0 }],
});
const FRESH: CategoryRow = {
  id: "cat-fresh", slug: "fresh", icon_url: null, parent_id: null, is_active: true, position: 99,
  category_translations: [{ lang_code: "az", title: "Fresh" }], product_categories: [{ count: 0 }],
};

async function createFresh() {
  fireEvent.click(screen.getByRole("button", { name: /New Category/ }));
  fireEvent.change(screen.getByLabelText("Title (az)"), { target: { value: "Fresh" } });
  mocks.adminJson.mockImplementation(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") mocks.rows = [...mocks.rows, FRESH];
    return { id: "cat-fresh" };
  });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, "", "/admin/categories");
});
afterEach(() => cleanup());

describe("#489: a saved category shows in the admin list at once", () => {
  it("finds the page of a main category or of its parent", () => {
    const roots = buildCategoryTree([...Array.from({ length: 30 }, (_, i) => root(i)),
      { ...FRESH, id: "cat-sub", parent_id: "cat-27", position: 0 }]);
    expect(pageOfCategory(roots, "cat-3", 25)).toBe(1);
    expect(pageOfCategory(roots, "cat-25", 25)).toBe(2);
    expect(pageOfCategory(roots, "cat-sub", 25)).toBe(2);
    expect(pageOfCategory(roots, "missing", 25)).toBeNull();
  });

  it("with few main categories the new one is on screen after the save", async () => {
    mocks.rows = [root(0), root(1)];
    render(React.createElement(AdminCategoriesPage));
    await screen.findByText("Main 0");
    await createFresh();
    expect(await screen.findByText("Fresh")).toBeTruthy();
  });

  it("with more than 25 main categories the list opens the page that holds the new one", async () => {
    mocks.rows = Array.from({ length: 25 }, (_, i) => root(i));
    render(React.createElement(AdminCategoriesPage));
    await screen.findByText("Main 0");
    await createFresh();
    expect(await screen.findByText("Fresh")).toBeTruthy();
    await waitFor(() => expect(window.location.search).toBe("?page=2"));
    expect(screen.queryByText("Main 0")).toBeNull();
  });

  it("an active search that hides the new category is cleared", async () => {
    mocks.rows = [root(0), root(1)];
    window.history.replaceState(null, "", "/admin/categories?q=main-01");
    render(React.createElement(AdminCategoriesPage));
    await screen.findByText("Main 1");
    expect(screen.queryByText("Main 0")).toBeNull();
    await createFresh();
    expect(await screen.findByText("Fresh")).toBeTruthy();
    await waitFor(() => expect(window.location.search).toBe(""));
  });
});
