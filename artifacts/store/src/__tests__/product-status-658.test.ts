import { describe, it, expect, vi, beforeEach } from "vitest";

// #658: the admin's hide / archive / restore helper and its messages.
const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/admin-fetch", () => ({ adminFetch: fetchMock }));
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `http://api${p}` }));

import { changeProductStatus, statusFailureText } from "@/pages/admin/products/product-status";

const t = (k: string) => ({
  "Admin.Products.status.inGiftBox": "part of {boxes}",
  "Admin.Products.status.batchOpen": "batch open",
  "Admin.Products.status.planLimit": "plan full",
  "Admin.Products.status.notChanged": "{count} not changed",
}[k] ?? k);

describe("product status (#658)", () => {
  beforeEach(() => fetchMock.mockReset());

  it("sends ids and status to the bulk-status route and returns what changed and what did not", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 207, json: async () => ({ updated: ["b"], failed: [{ id: "a", error: "product_in_gift_box", detail: "Box" }] }) });
    const r = await changeProductStatus(["a", "b"], "archived");
    expect(fetchMock).toHaveBeenCalledWith("http://api/admin/products/bulk-status", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ ids: ["a", "b"], status: "archived" }) }));
    expect(r).toEqual({ updated: ["b"], failed: [{ id: "a", error: "product_in_gift_box", detail: "Box" }] });
  });

  it("reports a refused request apart from a refused product", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 400, json: async () => ({ error: "invalid" }) });
    expect((await changeProductStatus(["a"], "hidden")).error).toBe("invalid");
  });

  it("writes one sentence per reason, naming the gift boxes once", () => {
    expect(statusFailureText(t, [
      { id: "a", error: "product_in_gift_box", detail: "Box 1" },
      { id: "b", error: "product_in_gift_box", detail: "Box 1" },
      { id: "c", error: "plan_limit_reached" },
      { id: "d", error: "not_found" },
    ])).toBe("part of Box 1 plan full 1 not changed");
  });
});
