// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor } from "@testing-library/react";
import BannersPage from "@/pages/admin/BannersPage";

// #541: these screens follow permissions; the tests render them as the owner.
vi.mock("@/lib/hooks/useAdminRole", async () => { const { adminRoleFor } = await import("./helpers/admin-role"); return { useAdminRole: () => adminRoleFor("admin") }; });
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: (table: string) => {
      if (table === "products") {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                order: async () => ({ data: [], error: null }),
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          order: () => ({
            order: async () => ({ data: [], error: null }),
          }),
        }),
      };
    },
  }),
}));

vi.mock("@/lib/admin-fetch", () => ({
  adminFetch: vi.fn(),
  adminJson: vi.fn(),
}));

vi.mock("@/lib/i18n/context");

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("CNT-006: BannersPage form inputs keep focus and stable DOM identity across keystrokes", () => {
  it('typing "Summer sale" into the banner title keeps focus and does not remount the input', async () => {
    const { baseElement } = render(React.createElement(BannersPage));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Admin\.Banners\.addBanner/ })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /Admin\.Banners\.addBanner/ }));

    const titleInput = baseElement.querySelector('input[name="title"]') as HTMLInputElement;
    expect(titleInput).toBeTruthy();
    titleInput.focus();
    expect(document.activeElement).toBe(titleInput);

    const text = "Summer sale";
    let typed = "";
    for (const ch of text) {
      typed += ch;
      fireEvent.change(titleInput, { target: { value: typed } });
      // Verify the exact same DOM node remains mounted and focused after every single character
      expect(baseElement.querySelector('input[name="title"]')).toBe(titleInput);
      expect(document.activeElement).toBe(titleInput);
    }

    expect(titleInput.value).toBe("Summer sale");
  });

  it("keeps focus on subtitle, CTA text, and CTA URL inputs while typing", async () => {
    const { baseElement } = render(React.createElement(BannersPage));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Admin\.Banners\.addBanner/ })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: /Admin\.Banners\.addBanner/ }));

    for (const [name, sample] of [
      ["subtitle", "Up to 50% off"],
      ["cta_text", "Shop now"],
    ] as const) {
      const input = baseElement.querySelector(`input[name="${name}"]`) as HTMLInputElement;
      expect(input).toBeTruthy();
      input.focus();
      expect(document.activeElement).toBe(input);

      let acc = "";
      for (const ch of sample) {
        acc += ch;
        fireEvent.change(input, { target: { value: acc } });
        expect(baseElement.querySelector(`input[name="${name}"]`)).toBe(input);
        expect(document.activeElement).toBe(input);
      }
      expect(input.value).toBe(sample);
    }

    fireEvent.click(screen.getByRole("radio", { name: "Admin.Banners.destinationCustom" }));
    const urlInput = baseElement.querySelector('input[name="cta_url"]') as HTMLInputElement;
    expect(urlInput).toBeTruthy();
    urlInput.focus();
    expect(document.activeElement).toBe(urlInput);

    let urlAcc = "";
    for (const ch of "/products") {
      urlAcc += ch;
      fireEvent.change(urlInput, { target: { value: urlAcc } });
      expect(baseElement.querySelector('input[name="cta_url"]')).toBe(urlInput);
      expect(document.activeElement).toBe(urlInput);
    }
    expect(urlInput.value).toBe("/products");
  });
});
