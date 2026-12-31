import { describe, it, expect, vi } from "vitest";
import { countedRange, isRangePastEnd, parsePaginationQuery } from "../../src/lib/pagination";

// #909: an offset past the last row, and a repeated paging parameter.
describe("countedRange", () => {
  it("answers the page and its total", async () => {
    const page = vi.fn(async () => ({ data: [1, 2], count: 7, error: null }));
    expect(await countedRange(page, 25, 25)).toEqual({ data: [1, 2], count: 7, error: null });
    expect(page).toHaveBeenCalledWith(25, 49);
  });

  it("answers an empty page with the real total when the offset is past the last row", async () => {
    const pastEnd = { code: "PGRST103", message: "Requested range not satisfiable" };
    const page = vi.fn(async (from: number) => (from === 0
      ? { data: [1], count: 3, error: null }
      : { data: null, count: null, error: pastEnd }));
    expect(await countedRange(page, 50, 25)).toEqual({ data: [], count: 3, error: null });
    expect(page).toHaveBeenNthCalledWith(2, 0, 0);
  });

  it("passes any other error through", async () => {
    const boom = { code: "XX000", message: "boom" };
    const page = vi.fn(async () => ({ data: null, count: null, error: boom }));
    expect(await countedRange(page, 0, 25)).toEqual({ data: [], count: 0, error: boom });
    expect(page).toHaveBeenCalledTimes(1);
  });

  it("knows the past-the-end code only", () => {
    expect(isRangePastEnd({ code: "PGRST103" })).toBe(true);
    expect(isRangePastEnd({ code: "PGRST116" })).toBe(false);
    expect(isRangePastEnd(null)).toBe(false);
  });
});

describe("parsePaginationQuery: a repeated parameter", () => {
  it.each([
    [{ limit: ["10", "20"] }],
    [{ offset: ["0", "25"] }],
    [{ q: ["a", "b"] }],
  ])("refuses %j instead of using the default", (query) => {
    expect(parsePaginationQuery(query)).toEqual({ ok: false, error: "Invalid pagination parameters" });
  });
});
