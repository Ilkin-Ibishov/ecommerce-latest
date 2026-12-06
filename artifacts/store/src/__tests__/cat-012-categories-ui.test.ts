// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  rows: [] as unknown[],
}));

vi.mock("@/lib/admin-fetch", () => ({ adminJson: vi.fn() }));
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

describe("CAT-012 UI: category delete dialog states top-level move and product unlink count", () => {
  it("explains subcategories move to top level and shows unlinked product count", async () => {
    mocks.rows = [
      {
        id: "cat-root",
        slug: "electronics",
        icon_url: null,
        parent_id: null,
        category_translations: [{ lang_code: "az", title: "Electronics" }],
        product_categories: [{ count: 4 }],
      },
      {
        id: "cat-sub",
        slug: "phones",
        icon_url: null,
        parent_id: "cat-root",
        category_translations: [{ lang_code: "az", title: "Phones" }],
        product_categories: [{ count: 2 }],
      },
    ];

    render(React.createElement(AdminCategoriesPage));
    await screen.findByText("Electronics");

    const rowButtons = screen.getByText("Electronics").closest("tr")!.querySelectorAll("button");
    fireEvent.click(rowButtons[rowButtons.length - 1]);

    const msgEl = await screen.findByText(/move to the top level/);
    expect(msgEl.textContent).toContain("4 product(s) will be unlinked");
  });
});
