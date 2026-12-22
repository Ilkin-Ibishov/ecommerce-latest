// The plain rules of fast entry on a goods receipt: what Enter means, what an answer means, the order of saving.
import { describe, it, expect, vi } from "vitest";
import { answerAction, enterAction, isScanCode, listFor, moveActive } from "@/lib/receipt-entry";
import { createEntryQueue } from "@/lib/receipt-entry-queue";

describe("enterAction", () => {
  it.each([
    ["nothing typed", "  ", null, { kind: "none" }],
    ["a name before its list", "şam", null, { kind: "lookup", text: "şam" }],
    ["the only match", "şam ", listFor("şam", ["A"]), { kind: "add", item: "A" }],
    ["several matches, none chosen", "saat", listFor("saat", ["A", "B"]), { kind: "highlight", index: 0 }],
    ["several matches, the second chosen", "saat", { ...listFor("saat", ["A", "B"]), active: 1 }, { kind: "add", item: "B" }],
    ["a list of an older text", "saat d", { ...listFor("saat", ["A", "B"]), active: 1 }, { kind: "lookup", text: "saat d" }],
    ["a scanned code over an older list", "4760001000165", listFor("saat", ["A"]), { kind: "queue", code: "4760001000165" }],
    ["a typed barcode whose list is open", "4760001000165", listFor("4760001000165", ["A"]), { kind: "add", item: "A" }],
  ])("%s", (_name, text, list, expected) => {
    expect(enterAction(text, list)).toEqual(expected);
  });

  it("takes only 6 digits or more as a scan", () => {
    expect(["4760001000165", "GG-PRF-002", "12345", "4760 001"].map(isScanCode)).toEqual([true, false, false, false]);
  });
});

describe("answerAction", () => {
  it("adds by itself only for one exact barcode", () => {
    expect(answerAction({ matched_by: "barcode", items: ["A"] })).toEqual({ kind: "add", item: "A" });
    expect(answerAction({ matched_by: "search", items: ["A"] })).toEqual({ kind: "choose" });
    expect(answerAction({ matched_by: "barcode", items: ["A", "B"] })).toEqual({ kind: "choose" });
    expect(answerAction({ matched_by: "search", items: [] })).toEqual({ kind: "notFound" });
  });
});

it("moveActive stops at the ends", () => {
  expect([moveActive(-1, 1, 3), moveActive(-1, -1, 3), moveActive(2, 1, 3), moveActive(0, -1, 3), moveActive(0, 1, 0)]).toEqual([0, 2, 2, 0, -1]);
});

describe("createEntryQueue", () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it("saves one at a time in order, goes on after a failure and refreshes once at the end", async () => {
    const done: string[] = [];
    let running = 0;
    let most = 0;
    const refresh = vi.fn(async () => {});
    const size = vi.fn();
    const queue = createEntryQueue<string>(async (e) => {
      most = Math.max(most, ++running);
      await wait(e === "1" ? 10 : 1); // the slow one is first: a race would put it last
      running--;
      done.push(e);
      return e !== "bad";
    }, refresh, size);
    for (const e of ["1", "2", "bad", "3"]) queue.push(e);
    await vi.waitFor(() => expect(size).toHaveBeenLastCalledWith(0));
    expect(done).toEqual(["1", "2", "bad", "3"]);
    expect(most).toBe(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("refreshes at every 5th line while lines keep coming, and never for failures alone", async () => {
    const refresh = vi.fn(async () => {});
    const size = vi.fn();
    const queue = createEntryQueue<number>(async (n) => n >= 0, refresh, size);
    for (let i = 0; i < 12; i++) queue.push(i);
    await vi.waitFor(() => expect(size).toHaveBeenLastCalledWith(0));
    expect(refresh).toHaveBeenCalledTimes(3);
    queue.push(-1);
    await vi.waitFor(() => expect(size).toHaveBeenLastCalledWith(0));
    await wait(5);
    expect(refresh).toHaveBeenCalledTimes(3);
  });
});
