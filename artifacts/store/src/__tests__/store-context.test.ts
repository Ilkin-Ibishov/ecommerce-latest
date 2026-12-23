import { describe, it, expect, vi } from "vitest";
import { DEFAULT_STORE_ID, getStoreId, setStoreId, storeFetch } from "../lib/store-context";

describe("store context", () => {
  it("starts on the first store", () => {
    expect(getStoreId()).toBe(DEFAULT_STORE_ID);
  });
  it("ignores values that are not UUIDs", () => {
    setStoreId("not-a-uuid");
    setStoreId(undefined);
    expect(getStoreId()).toBe(DEFAULT_STORE_ID);
  });
  it("adds x-store-id to every request and keeps other headers", async () => {
    const spy = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response("{}"));
    vi.stubGlobal("fetch", spy);
    const other = "11111111-2222-4333-8444-555555555555";
    setStoreId(other);
    await storeFetch("https://x.test/rest/v1/products", { headers: { apikey: "k" } });
    const init = spy.mock.calls[0][1] ?? {};
    const h = new Headers(init.headers);
    expect(h.get("x-store-id")).toBe(other);
    expect(h.get("apikey")).toBe("k");
    vi.unstubAllGlobals();
  });
});
