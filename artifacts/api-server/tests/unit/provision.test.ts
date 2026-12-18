import { describe, it, expect, vi } from "vitest";
import { PROVISION_STEPS, ownerAuthEmail, runProvisioning, type ProvisionStep, type StepImpl } from "../../src/lib/platform/provision";

function impls(over: Partial<Record<ProvisionStep, Partial<StepImpl>>> = {}) {
  const calls: ProvisionStep[] = [];
  const out = {} as Record<ProvisionStep, StepImpl>;
  for (const s of PROVISION_STEPS) {
    out[s] = {
      isDone: over[s]?.isDone ?? (async () => false),
      run: over[s]?.run ?? (async () => { calls.push(s); }),
    };
  }
  return { out, calls };
}

describe("runProvisioning", () => {
  it("holds everything after the pre-gate steps while activation is off", async () => {
    const { out, calls } = impls();
    const r = await runProvisioning(out, { activationEnabled: false });
    expect(calls).toEqual(["seed", "domain"]);
    expect(r.held).toEqual(["owner", "register", "smoke", "activate"]);
  });
  it("runs all steps in order when enabled", async () => {
    const { out, calls } = impls();
    const r = await runProvisioning(out, { activationEnabled: true });
    expect(calls).toEqual([...PROVISION_STEPS]);
    expect(r.failed).toBeUndefined();
  });
  it("skips steps already done, so a rerun resumes", async () => {
    const { out, calls } = impls({ seed: { isDone: async () => true }, domain: { isDone: async () => true } });
    const r = await runProvisioning(out, { activationEnabled: true });
    expect(r.skipped).toEqual(["seed", "domain"]);
    expect(calls).toEqual(["owner", "register", "smoke", "activate"]);
  });
  it("stops at the first failure and never activates", async () => {
    const activate = vi.fn();
    const { out } = impls({ owner: { run: async () => { throw new Error("identity not ready"); } }, activate: { run: activate } });
    const r = await runProvisioning(out, { activationEnabled: true });
    expect(r.failed).toEqual({ step: "owner", error: "identity not ready" });
    expect(r.held).toEqual(["register", "smoke", "activate"]);
    expect(activate).not.toHaveBeenCalled();
  });
});

describe("ownerAuthEmail", () => {
  it("is unique per store for the same phone", () => {
    expect(ownerAuthEmail("+994501234567", "s1")).toBe("994501234567.s1@phoneauth.internal");
    expect(ownerAuthEmail("+994501234567", "s2")).not.toBe(ownerAuthEmail("+994501234567", "s1"));
  });
});
