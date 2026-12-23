import { describe, it, expect } from "vitest";
import { shortLines } from "../../src/services/order-short-lines";
import type { OrderDb } from "../../src/services/order-quote";

// S9 audit finding 4: a short-stock refusal names every short line. A fake database answers the two reads.
function fakeDb(avail: Array<{ variant_id: string; available_quantity: number | null }>, holds: Array<{ variant_id: string; quantity: number }>) {
  const reads: string[] = [];
  const db = {
    from(table: string) {
      reads.push(table);
      const data = table === "product_variant_availability" ? avail : holds;
      const c: Record<string, unknown> = { select: () => c, in: () => c, eq: () => c, then: (res: (v: unknown) => void) => res({ data, error: null }) };
      return c;
    },
  };
  return { db: db as unknown as OrderDb, reads };
}

describe("shortLines", () => {
  it("names every short line, adding up lines of one variant, and skips untracked stock", async () => {
    const { db, reads } = fakeDb(
      [{ variant_id: "a", available_quantity: 2 }, { variant_id: "b", available_quantity: 0 }, { variant_id: "c", available_quantity: null }],
      [],
    );
    const short = await shortLines(db, [
      { variant_id: "a", quantity: 2, title: "A" },
      { variant_id: "a", quantity: 1, title: "A" },
      { variant_id: "b", quantity: 1, title: "B" },
      { variant_id: "c", quantity: 50, title: "C" },
      { variant_id: null, quantity: 1, title: "no variant" },
    ]);
    expect(short).toEqual([
      { variant_id: "a", title: "A", needed: 3, available: 2 },
      { variant_id: "b", title: "B", needed: 1, available: 0 },
    ]);
    expect(reads).toEqual(["product_variant_availability"]);
  });

  it("counts the order's own holds as free on an edit", async () => {
    const { db } = fakeDb([{ variant_id: "a", available_quantity: 1 }], [{ variant_id: "a", quantity: 2 }]);
    expect(await shortLines(db, [{ variant_id: "a", quantity: 3, title: "A" }], ["item-1"])).toEqual([]);
    expect(await shortLines(db, [{ variant_id: "a", quantity: 4, title: "A" }], ["item-1"])).toEqual([
      { variant_id: "a", title: "A", needed: 4, available: 3 },
    ]);
  });

  it("matches edit_order when on hand is below the holds (#488): units the order held are never short", async () => {
    // on hand 4, this order holds 3, another order holds 3: the view clamps available at 0, so free = own 3.
    const { db } = fakeDb([{ variant_id: "a", available_quantity: 0 }], [{ variant_id: "a", quantity: 3 }]);
    expect(await shortLines(db, [{ variant_id: "a", quantity: 3, title: "A" }], ["item-1"])).toEqual([]);
    expect(await shortLines(db, [{ variant_id: "a", quantity: 4, title: "A" }], ["item-1"])).toEqual([
      { variant_id: "a", title: "A", needed: 4, available: 3 },
    ]);
  });
});
