import { describe, expect, it } from "vitest";
import { parseConfig, parseVerification, addProjectDomain } from "../../src/lib/platform/own-domain-vercel";
import { apexOf, wwwOf } from "../../src/lib/platform/own-domain";
import { domainExpired } from "../../src/routes/platform/domains-expire-due";
import { onboardingSteps } from "../../src/routes/admin/onboarding";

// S15 own domain and onboarding (design note s15-plans-and-trial §7, §8). The Vercel shapes follow its docs;
// they were not checked against the live API.

describe("Vercel response parsing", () => {
  it("reads the rank 1 A record for the apex", () => {
    const r = parseConfig("gulnar.az", true, {
      misconfigured: true,
      recommendedIPv4: [{ rank: 2, value: ["1.1.1.1"] }, { rank: 1, value: ["2.2.2.2", "3.3.3.3"] }],
    });
    expect(r).toEqual({ record: { type: "A", name: "gulnar.az", value: "2.2.2.2" }, misconfigured: true });
  });

  it("reads the CNAME for www without its trailing dot", () => {
    const r = parseConfig("www.gulnar.az", false, { misconfigured: false, recommendedCNAME: [{ rank: 1, value: "x.vercel-dns.com." }] });
    expect(r).toEqual({ record: { type: "CNAME", name: "www.gulnar.az", value: "x.vercel-dns.com" }, misconfigured: false });
  });

  it("gives null values when Vercel recommends nothing", () => {
    expect(parseConfig("gulnar.az", true, {})).toEqual({ record: { type: "A", name: "gulnar.az", value: null }, misconfigured: null });
  });

  it("keeps only TXT verification entries", () => {
    expect(
      parseVerification({
        verification: [
          { type: "TXT", domain: "_vercel.gulnar.az", value: "vc-domain-verify=abc" },
          { type: "CNAME", domain: "x", value: "y" },
        ],
      }),
    ).toEqual([{ type: "TXT", name: "_vercel.gulnar.az", value: "vc-domain-verify=abc" }]);
  });

  it("adds www as a 308 redirect to the apex and reads verified:false", async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const fakeFetch = (async (url: string, init: { body?: string }) => {
      calls.push({ url, body: init.body ? JSON.parse(init.body) : null });
      return new Response(JSON.stringify({ verified: false, verification: [{ type: "TXT", domain: "_vercel.gulnar.az", value: "v" }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await addProjectDomain({ token: "t", projectId: "p", teamId: "team" }, "www.gulnar.az", "gulnar.az", fakeFetch);
    expect(calls[0].url).toBe("https://api.vercel.com/v10/projects/p/domains?teamId=team");
    expect(calls[0].body).toEqual({ name: "www.gulnar.az", redirect: "gulnar.az", redirectStatusCode: 308 });
    expect(r).toEqual({ ok: true, verified: false, verification: [{ type: "TXT", name: "_vercel.gulnar.az", value: "v" }] });
  });
});

describe("own domain helpers", () => {
  it("treats www and the apex as one domain", () => {
    expect(apexOf("www.gulnar.az")).toBe("gulnar.az");
    expect(apexOf("gulnar.az")).toBe("gulnar.az");
    expect(wwwOf("gulnar.az")).toBe("www.gulnar.az");
  });

  it("removes the domain only after the grace days past the last Pro period", () => {
    const now = new Date("2027-03-15T00:00:00Z");
    expect(domainExpired(true, null, now)).toBe(false);
    expect(domainExpired(false, null, now)).toBe(true);
    expect(domainExpired(false, "2027-03-13T00:00:00Z", now)).toBe(false);
    expect(domainExpired(false, "2027-03-11T00:00:00Z", now)).toBe(true);
  });
});

describe("onboarding checklist", () => {
  it("marks steps from what the store has; delivery waits for S10", () => {
    expect(onboardingSteps({ products: 0, whatsappConfigured: false, storeStatus: "provisioning", paused: false })).toEqual([
      { id: "first_product", status: "todo" },
      { id: "whatsapp_sender", status: "todo" },
      { id: "delivery_methods", status: "not_available" },
      { id: "store_live", status: "todo", reason: "platform" },
    ]);
    const live = onboardingSteps({ products: 3, whatsappConfigured: true, storeStatus: "active", paused: false });
    expect(live.map((s) => s.status)).toEqual(["done", "done", "not_available", "done"]);
    expect(onboardingSteps({ products: 3, whatsappConfigured: true, storeStatus: "active", paused: true })[3]).toEqual({ id: "store_live", status: "todo", reason: "paused" });
    expect(onboardingSteps({ products: 3, whatsappConfigured: true, storeStatus: "suspended", paused: false })[3]).toEqual({ id: "store_live", status: "todo", reason: "platform" });
    // Renewing does not open a store the platform closed, so a closed and paused store still says "platform".
    expect(onboardingSteps({ products: 3, whatsappConfigured: true, storeStatus: "suspended", paused: true })[3]).toEqual({ id: "store_live", status: "todo", reason: "platform" });
  });
});
