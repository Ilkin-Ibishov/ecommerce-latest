// @vitest-environment jsdom
// Settings › Own domain (#415, canvas AdminDomain): lock for non-Pro, enter, records with states, check, remove.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ adminJson: vi.fn() }));

vi.mock("wouter", () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => React.createElement("a", { href }, children),
  useLocation: () => ["/admin/domain", vi.fn()],
}));
vi.mock("@/lib/admin-fetch", async () => {
  const actual = await vi.importActual<typeof import("@/lib/admin-fetch")>("@/lib/admin-fetch");
  return { ...actual, adminJson: mocks.adminJson };
});
vi.mock("@/lib/api", () => ({ apiUrl: (p: string) => `/api${p}` }));
vi.mock("@/lib/i18n/context");

import DomainPage from "@/pages/admin/DomainPage";
import { cleanDomainInput, domainPill, looksLikeDomain } from "@/lib/own-domain-view";

function route(handlers: Record<string, (init?: RequestInit) => unknown>) {
  mocks.adminJson.mockImplementation(async (url: string, init?: RequestInit) => {
    const h = handlers[`${init?.method ?? "GET"} ${url}`];
    if (!h) throw new Error(`unexpected ${init?.method ?? "GET"} ${url}`);
    return h(init);
  });
}

const domain = { hostname: "gulnar.az", www: "www.gulnar.az", txt_verified: true, is_primary: false };
const records = [
  { type: "TXT", name: "_shop-verify.gulnar.az", value: "tok", state: "found" },
  { type: "CNAME", name: "gulnar.az", value: "customers.satio.website" },
  { type: "CNAME", name: "www.gulnar.az", value: "customers.satio.website" },
];

beforeEach(() => {
  mocks.adminJson.mockReset();
});
afterEach(cleanup);

describe("own domain input", () => {
  it("cleans what the owner pastes and spots non-domains", () => {
    expect(cleanDomainInput(" https://www.Gulnar.az/shop?x=1 ")).toBe("gulnar.az");
    expect(looksLikeDomain("gulnar.az")).toBe(true);
    expect(looksLikeDomain("1.2.3.4")).toBe(false);
    expect(looksLikeDomain("gulnar")).toBe(false);
    expect(domainPill("hosting_error").tone).toBe("danger");
    expect(domainPill(null).key).toBe("pill_unknown");
  });
});

describe("DomainPage", () => {
  it("shows the Pro lock with a link to the plan when the store cannot add a domain", async () => {
    route({ "GET /api/admin/domain": () => ({ data: { allowed: true, can_add: false, domain: null, records: [], status: null } }) });
    render(React.createElement(DomainPage));
    expect(await screen.findByText("Admin.Domain.lockTitle")).toBeTruthy();
    expect(screen.getByText("Admin.Domain.goPro").closest("a")?.getAttribute("href")).toBe("/admin/plan");
    expect(screen.queryByText("Admin.Domain.add")).toBeNull();
  });

  it("adds the cleaned domain", async () => {
    const add = vi.fn(() => ({ data: { domain, records } }));
    route({
      "GET /api/admin/domain": () => ({ data: { allowed: true, can_add: true, domain: null, records: [], status: null } }),
      "POST /api/admin/domain": add,
    });
    render(React.createElement(DomainPage));
    const input = await screen.findByPlaceholderText("Admin.Domain.hostnamePlaceholder");
    fireEvent.change(input, { target: { value: "www.Gulnar.az" } });
    fireEvent.click(screen.getByText("Admin.Domain.add"));
    await waitFor(() => expect(add).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String((add.mock.calls[0] as unknown as [RequestInit])[0].body))).toEqual({ hostname: "gulnar.az" });
  });

  it("shows each record with its state, and what Check answered", async () => {
    route({
      "GET /api/admin/domain": () => ({ data: { allowed: true, can_add: true, domain, records, status: null } }),
      "POST /api/admin/domain/check": () => ({ data: { status: "waiting_for_dns", domain, records: records.map((r) => ({ ...r, state: r.type === "TXT" ? "found" : "missing" })) } }),
    });
    render(React.createElement(DomainPage));
    expect(await screen.findByText("_shop-verify.gulnar.az")).toBeTruthy();
    expect(screen.getAllByText("Admin.Domain.state_unknown")).toHaveLength(2);
    fireEvent.click(screen.getByText("Admin.Domain.check"));
    expect(await screen.findByText("Admin.Domain.status_waiting_for_dns")).toBeTruthy();
    expect(screen.getAllByText("Admin.Domain.state_missing")).toHaveLength(2);
    expect(screen.getByText("Admin.Domain.pill_waiting")).toBeTruthy();
  });

  it("tells the owner to forward the root to www when www became the main address", async () => {
    route({
      "GET /api/admin/domain": () => ({ data: { allowed: true, can_add: true, domain: { ...domain, is_primary: true, primary_host: "www.gulnar.az" }, records, status: "active_www" } }),
    });
    render(React.createElement(DomainPage));
    expect(await screen.findByText("Admin.Domain.wwwTitle")).toBeTruthy();
    expect(screen.getByText("Admin.Domain.pill_active_www")).toBeTruthy();
    expect(screen.getByText("Admin.Domain.check")).toBeTruthy();
  });

  it("asks before disconnecting the domain", async () => {
    const del = vi.fn(() => ({ data: { removed: "gulnar.az" } }));
    route({
      "GET /api/admin/domain": () => ({ data: { allowed: true, can_add: true, domain: { ...domain, is_primary: true }, records, status: "active" } }),
      "DELETE /api/admin/domain": del,
    });
    render(React.createElement(DomainPage));
    expect(await screen.findByText("Admin.Domain.activeTitle")).toBeTruthy();
    fireEvent.click(screen.getByText("Admin.Domain.remove"));
    expect(del).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Admin.Domain.removeYes"));
    await waitFor(() => expect(del).toHaveBeenCalledTimes(1));
  });
});
