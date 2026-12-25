// @vitest-environment jsdom
// UI/UX audit P0: shop window tabs show the shop's name, not "Satio".
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { render, cleanup } from "@testing-library/react";

vi.mock("@/lib/settings/context", () => ({ useSettings: () => ({ getStoreName: () => "Golden Gifts" }) }));
import { usePageTitle } from "@/lib/usePageTitle";

function Page({ page, noindex }: { page?: string | null; noindex?: boolean }) {
  usePageTitle("az", page, noindex);
  return null;
}

afterEach(cleanup);

describe("usePageTitle", () => {
  it("names the page and the shop, and the shop alone on the home page", () => {
    render(<Page page="Səbət" />);
    expect(document.title).toBe("Səbət — Golden Gifts");
    cleanup();
    render(<Page page={null} />);
    expect(document.title).toBe("Golden Gifts");
  });

  it("keeps private pages such as checkout out of search engines", () => {
    render(<Page page="Sifariş ver" noindex />);
    expect(document.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex, nofollow");
  });
});
