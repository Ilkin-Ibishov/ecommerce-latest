import { describe, expect, it } from "vitest";
import {
  certificateTimedOut, cloudflareSaasEnv, cnameRecords, ensureCustomHostname, hostState, pairState, removeCustomHostname, retryCertificate, wwwOnly,
} from "../../src/lib/platform/own-domain-cloudflare";
import { apexOf, wwwOf } from "../../src/lib/platform/own-domain";
import { domainExpired } from "../../src/routes/platform/domains-expire-due";
import { onboardingSteps } from "../../src/lib/onboarding-checklist";

// S15 own domain and onboarding (design note s15-plans-and-trial §7, §8). The Cloudflare shapes follow its docs
// (#415); they were not checked against the live API.

describe("Cloudflare custom hostnames (#415)", () => {
  const cfg = { token: "t", zoneId: "z1", cnameTarget: "customers.satio.website" };
  type Call = { url: string; method: string; body: unknown };
  const fake = (answers: Array<[number, unknown]>) => {
    const calls: Call[] = [];
    const f = (async (url: string, init: { method: string; body?: string }) => {
      calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null });
      const [status, body] = answers.shift() ?? [500, {}];
      return new Response(JSON.stringify(body), { status });
    }) as unknown as typeof fetch;
    return { f, calls };
  };
  const host = (status: string, ssl: string) => ({ id: "h1", hostname: "gulnar.az", status, ssl: { status: ssl } });

  it("reads its settings only when all three are set", () => {
    expect(cloudflareSaasEnv({ CF_SAAS_API_TOKEN: "t", CF_SAAS_ZONE_ID: "z" })).toBeNull();
    expect(cloudflareSaasEnv({ CF_SAAS_API_TOKEN: "t", CF_SAAS_ZONE_ID: "z", CF_SAAS_CNAME_TARGET: "Customers.Satio.Website." }))
      .toEqual({ token: "t", zoneId: "z", cnameTarget: "customers.satio.website" });
  });

  it("creates the host with HTTP validation when the zone does not have it", async () => {
    const { f, calls } = fake([[200, { success: true, result: [] }], [200, { success: true, result: host("pending", "pending_validation") }]]);
    const h = await ensureCustomHostname(cfg, "gulnar.az", f);
    expect(calls[0]).toMatchObject({ method: "GET", url: "https://api.cloudflare.com/client/v4/zones/z1/custom_hostnames?hostname=gulnar.az" });
    expect(calls[1]).toMatchObject({ method: "POST", url: "https://api.cloudflare.com/client/v4/zones/z1/custom_hostnames" });
    expect(calls[1].body).toEqual({ hostname: "gulnar.az", ssl: { method: "http", type: "dv", settings: { min_tls_version: "1.2" } } });
    expect(h).toEqual({ id: "h1", hostname: "gulnar.az", status: "pending", ssl: { status: "pending_validation" } });
  });

  it("reuses a host the zone already has and gives null when Cloudflare refuses", async () => {
    const found = fake([[200, { success: true, result: [host("active", "active")] }]]);
    expect((await ensureCustomHostname(cfg, "gulnar.az", found.f))?.id).toBe("h1");
    expect(found.calls).toHaveLength(1);
    const refused = fake([[200, { success: true, result: [] }], [403, { success: false, errors: [{ code: 1404, message: "No quota" }] }]]);
    expect(await ensureCustomHostname(cfg, "gulnar.az", refused.f)).toBeNull();
  });

  it("removes by id and counts a missing host as removed", async () => {
    const del = fake([[200, { success: true, result: [host("active", "active")] }], [200, { success: true, result: { id: "h1" } }]]);
    expect(await removeCustomHostname(cfg, "gulnar.az", del.f)).toBe(true);
    expect(del.calls[1]).toMatchObject({ method: "DELETE", url: "https://api.cloudflare.com/client/v4/zones/z1/custom_hostnames/h1" });
    expect(await removeCustomHostname(cfg, "gulnar.az", fake([[200, { success: true, result: [] }]]).f)).toBe(true);
    expect(await removeCustomHostname(cfg, "gulnar.az", fake([[500, {}]]).f)).toBe(false);
  });

  it("maps hostname and certificate status to one step", () => {
    expect(hostState(host("pending", "pending_validation"))).toBe("waiting_for_dns");
    expect(hostState(host("active", "pending_issuance"))).toBe("issuing_certificate");
    expect(hostState(host("active", "active"))).toBe("active");
    expect(hostState(host("blocked", "active"))).toBe("error");
    expect(hostState(host("pending", "validation_timed_out"))).toBe("error");
    expect(certificateTimedOut(host("pending", "validation_timed_out"))).toBe(true);
    expect(pairState(["active", "issuing_certificate"])).toBe("issuing_certificate");
    expect(pairState(["waiting_for_dns", "error"])).toBe("error");
    expect(pairState(["active", "active"])).toBe("active");
  });

  it("goes live on www when only the apex record is missing or broken", () => {
    expect(wwwOnly("waiting_for_dns", "active")).toBe(true);
    expect(wwwOnly("error", "active")).toBe(true);
    expect(wwwOnly("issuing_certificate", "active")).toBe(false);
    expect(wwwOnly("active", "active")).toBe(false);
    expect(wwwOnly("waiting_for_dns", "issuing_certificate")).toBe(false);
  });

  it("restarts a timed-out certificate with a PATCH", async () => {
    const { f, calls } = fake([[200, { success: true, result: {} }]]);
    expect(await retryCertificate(cfg, "h1", f)).toBe(true);
    expect(calls[0]).toMatchObject({ method: "PATCH", url: "https://api.cloudflare.com/client/v4/zones/z1/custom_hostnames/h1" });
  });

  it("points both the apex and www at the one target", () => {
    expect(cnameRecords(cfg, "gulnar.az", "www.gulnar.az")).toEqual([
      { type: "CNAME", name: "gulnar.az", value: "customers.satio.website" },
      { type: "CNAME", name: "www.gulnar.az", value: "customers.satio.website" },
    ]);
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
  it("marks steps from what the store has", () => {
    expect(onboardingSteps({ products: 0, whatsappConfigured: false, hasDeliveryMethod: false, storeStatus: "provisioning", paused: false })).toEqual([
      { id: "first_product", status: "todo" },
      { id: "whatsapp_sender", status: "todo" },
      { id: "delivery_methods", status: "todo" },
      { id: "store_live", status: "todo", reason: "platform" },
    ]);
    const live = onboardingSteps({ products: 3, whatsappConfigured: true, hasDeliveryMethod: true, storeStatus: "active", paused: false });
    expect(live.map((s) => s.status)).toEqual(["done", "done", "done", "done"]);
    expect(onboardingSteps({ products: 3, whatsappConfigured: true, hasDeliveryMethod: true, storeStatus: "active", paused: true })[3]).toEqual({ id: "store_live", status: "todo", reason: "paused" });
    expect(onboardingSteps({ products: 3, whatsappConfigured: true, hasDeliveryMethod: true, storeStatus: "suspended", paused: false })[3]).toEqual({ id: "store_live", status: "todo", reason: "platform" });
    // Renewing does not open a store the platform closed, so a closed and paused store still says "platform".
    expect(onboardingSteps({ products: 3, whatsappConfigured: true, hasDeliveryMethod: true, storeStatus: "suspended", paused: true })[3]).toEqual({ id: "store_live", status: "todo", reason: "platform" });
  });
});
