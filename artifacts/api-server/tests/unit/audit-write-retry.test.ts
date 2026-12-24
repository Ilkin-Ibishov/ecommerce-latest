// #656: a failed audit insert is tried once more and then reported to Sentry, never only a server log line.
import { describe, it, expect, vi, beforeEach } from "vitest";

const reported = vi.hoisted(() => ({ calls: [] as unknown[][] }));
vi.mock("../../src/lib/observability", () => ({
  reportRequestError: (...args: unknown[]) => { reported.calls.push(args); },
}));

import { writeAudit } from "../../src/lib/audit";

function fakeReq() {
  const errors: unknown[] = [];
  return { req: { log: { info: () => {}, error: (o: unknown) => errors.push(o) }, store: { id: "s-1" } }, errors };
}

function db(results: Array<{ error: unknown }>) {
  const inserts: unknown[] = [];
  return {
    inserts,
    handle: { from: () => ({ insert: (row: unknown) => { inserts.push(row); return Promise.resolve(results.shift() ?? { error: null }); } }) },
  };
}

const settle = () => new Promise((r) => setTimeout(r, 400));

describe("writeAudit (#656)", () => {
  beforeEach(() => { reported.calls = []; });

  it("writes once when the insert works", async () => {
    const { handle, inserts } = db([{ error: null }]);
    const { req } = fakeReq();
    writeAudit({ admin: handle as never, req: req as never, actorId: "u-1", action: "update_product", entityType: "product", entityId: null });
    await settle();
    expect(inserts).toHaveLength(1);
    expect(reported.calls).toHaveLength(0);
  });

  it("tries once more after a failed insert and stays quiet when the retry works", async () => {
    const { handle, inserts } = db([{ error: { message: "timeout" } }, { error: null }]);
    const { req, errors } = fakeReq();
    writeAudit({ admin: handle as never, req: req as never, actorId: "u-1", action: "cash_owner_take_out", entityType: "cash_movement" });
    await settle();
    expect(inserts).toHaveLength(2);
    expect(errors).toHaveLength(0);
    expect(reported.calls).toHaveLength(0);
  });

  it("reports to Sentry when the retry fails too", async () => {
    const { handle, inserts } = db([{ error: { message: "down" } }, { error: { message: "down" } }]);
    const { req, errors } = fakeReq();
    writeAudit({ admin: handle as never, req: req as never, actorId: "u-1", action: "delete_product", entityType: "product", entityId: "p-1" });
    await settle();
    expect(inserts).toHaveLength(2);
    expect(errors).toHaveLength(1);
    expect(reported.calls).toHaveLength(1);
    expect(String(reported.calls[0]![2])).toContain("delete_product");
  });
});
