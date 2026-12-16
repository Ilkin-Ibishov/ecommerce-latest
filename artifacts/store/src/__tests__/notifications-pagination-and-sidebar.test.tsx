// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, waitFor, screen, cleanup } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";

const mocks = vi.hoisted(() => ({
  userFetchSpy: vi.fn(),
}));

vi.mock("@/lib/user-fetch", () => ({
  userFetch: mocks.userFetchSpy,
}));

vi.mock("@/lib/api", () => ({
  apiUrl: (p: string) => `/api${p}`,
}));

vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => k, locale: "az" }),
}));

vi.mock("@/components/admin/LocaleSwitcher", () => ({
  LocaleSwitcher: () => null,
}));

import NotificationCenterPage from "@/pages/admin/NotificationCenterPage";
import { AdminSidebar } from "@/pages/admin/admin-layout/AdminSidebar";

function jsonRes(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("NotificationCenterPage pagination and AdminSidebar sticky/no-scroll", () => {
  beforeEach(() => {
    mocks.userFetchSpy.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("fetches paginated /admin/inbox and renders pagination links when total exceeds page size", async () => {
    const requestedUrls: string[] = [];
    mocks.userFetchSpy.mockImplementation((url: string) => {
      requestedUrls.push(url);
      if (url.startsWith("/api/admin/inbox")) {
        return Promise.resolve(
          jsonRes({
            needs_you: [],
            events: [
              {
                id: "order-1",
                kind: "order_created",
                time: "2026-12-16T10:00:00Z",
                actor_id: null,
                actor_name: null,
                unread: true,
                order_id: "12345678",
                customer_name: "Test User",
                link: "/admin/orders",
              },
            ],
            seen_at: null,
            events_total: 45,
            events_page: 2,
            events_limit: 20,
            latest_event_time: "2026-12-16T11:00:00Z",
          }),
        );
      }
      if (url.startsWith("/api/platform/notifications")) {
        return Promise.resolve(jsonRes({ data: [], unread_count: 0 }));
      }
      return Promise.resolve(jsonRes({}));
    });

    const { hook } = memoryLocation({ path: "/admin/notifications", searchPath: "page=2", record: true });
    render(
      <WouterRouter hook={hook}>
        <NotificationCenterPage />
      </WouterRouter>,
    );

    await waitFor(() => {
      expect(requestedUrls).toContain("/api/admin/inbox?page=2&limit=20");
    });

    const paginationNav = await screen.findByRole("navigation", { name: "Admin.Common.paginationAria" });
    expect(paginationNav).toBeTruthy();

    const page1Link = screen.getByRole("link", { name: "Admin.Common.pageNAria" });
    expect(page1Link).toBeTruthy();
  });

  it("renders AdminSidebar with sticky top-0 full dvh height, no inset-auto override, and hidden desktop scrollbar", () => {
    const { hook } = memoryLocation({ path: "/admin/notifications", record: true });
    const { container } = render(
      <WouterRouter hook={hook}>
        <AdminSidebar
          sidebarRef={{ current: null }}
          closeButtonRef={{ current: null }}
          isMobile={false}
          sidebarOpen={false}
          setSidebarOpen={() => {}}
          storeName="Golden Gifts"
          logoUrl={null}
          userRole="admin"
          location="/admin/notifications"
          inboxCount={3}
          adminLocale="az"
          setAdminLocale={() => {}}
          onSignOut={() => {}}
        />
      </WouterRouter>,
    );

    const aside = container.querySelector("#admin-sidebar");
    expect(aside).toBeTruthy();
    const asideClass = aside?.getAttribute("class") ?? "";
    expect(asideClass).toContain("md:sticky");
    expect(asideClass).toContain("md:top-0");
    expect(asideClass).toContain("md:h-dvh");
    expect(asideClass).not.toContain("md:inset-auto");

    const navScrollWrap = aside?.querySelector(".overflow-y-auto");
    expect(navScrollWrap).toBeTruthy();
    const wrapClass = navScrollWrap?.getAttribute("class") ?? "";
    expect(wrapClass).toContain("md:[scrollbar-width:none]");
  });
});
