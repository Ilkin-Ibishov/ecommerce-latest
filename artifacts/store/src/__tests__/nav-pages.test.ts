import { describe, expect, it } from "vitest";
import { resolveNavPages, type NavPage } from "@/lib/nav-pages";

describe("resolveNavPages", () => {
  const base: NavPage = {
    id: "1",
    slug: "about",
    title: "About",
    show_in_footer: true,
    sort_order: 1,
  };

  it("keeps pages with non-empty titles", () => {
    const result = resolveNavPages([base]);
    expect(result).toEqual([base]);
  });

  it("falls back to another locale title when active locale title is empty", () => {
    const empty = { ...base, title: "   " };
    const fallback = { ...base, title: "Haqqımızda" };
    const result = resolveNavPages([empty], [fallback]);
    expect(result).toEqual([{ ...base, title: "Haqqımızda" }]);
  });

  it("hides pages whose title is empty in both active and fallback locales", () => {
    const empty = { ...base, title: "" };
    const emptyFallback = { ...base, title: "  " };
    const result = resolveNavPages([empty], [emptyFallback]);
    expect(result).toEqual([]);
  });
});
