// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, cleanup, screen, waitFor } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { I18nProvider } from "@/lib/i18n/context";
import { SettingsProvider, DEFAULT_SETTINGS } from "@/lib/settings/context";
import CmsPage from "@/pages/storefront/CmsPage";

const fetchMock = vi.fn();

beforeEach(() => {
  localStorage.clear();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.head.querySelectorAll('link[data-cms-seo="true"]').forEach((n) => n.remove());
});

function renderCms(locale: string, slug: string) {
  const { hook } = memoryLocation({ path: `/${locale}/page/${slug}` });
  return render(
    React.createElement(
      WouterRouter,
      { hook },
      React.createElement(
        SettingsProvider,
        null,
        React.createElement(I18nProvider, { locale }, React.createElement(CmsPage, { locale, slug })),
      ),
    ),
  );
}

function mockResponses(pageStatus: number, pageBody: unknown) {
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/site-settings")) {
      return new Response(JSON.stringify(DEFAULT_SETTINGS), { status: 200 });
    }
    return new Response(JSON.stringify(pageBody), { status: pageStatus });
  });
}

describe("CmsPage", () => {
  it("renders resolved page content and manages hreflang link tags", async () => {
    mockResponses(200, {
      id: "pg-1",
      slug: "about",
      available_locales: ["az", "ru"],
      translation: {
        id: "tr-1",
        locale: "ru",
        title: "О нас",
        content: "<p>Welcome to Satio</p>",
        meta_title: "About Satio",
        meta_description: null,
      },
    });

    const { unmount } = renderCms("ru", "about");
    expect(await screen.findByText("Welcome to Satio")).toBeTruthy();

    await waitFor(() => {
      const links = Array.from(document.head.querySelectorAll('link[data-cms-seo="true"]'));
      expect(links.map((l) => l.getAttribute("hreflang"))).toEqual(["az", "ru"]);
      expect(links[1].getAttribute("href")).toContain("/ru/page/about");
    });

    unmount();
    expect(document.head.querySelectorAll('link[data-cms-seo="true"]')).toHaveLength(0);
  });

  it("renders not-found state on 404 without injecting hreflang links", async () => {
    mockResponses(404, { error: "Page not found" });
    renderCms("az", "missing-slug");
    expect(await screen.findByRole("heading", { level: 1 })).toBeTruthy();
    expect(document.head.querySelectorAll('link[data-cms-seo="true"]')).toHaveLength(0);
  });
});
