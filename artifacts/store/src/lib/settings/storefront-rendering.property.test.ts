// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, cleanup, screen, waitFor } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { I18nProvider } from "@/lib/i18n/context";
import { SettingsProvider, DEFAULT_SETTINGS, type SiteSettings } from "@/lib/settings/context";
import { clearNavPagesCache } from "@/lib/queries/useNavPages";
import StorefrontFooter from "@/components/storefront/Footer";

const fetchMock = vi.fn();

beforeEach(() => {
  localStorage.clear();
  clearNavPagesCache();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderFooter(settings: SiteSettings, pages: unknown[] = []) {
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/site-settings")) {
      return new Response(JSON.stringify(settings), { status: 200 });
    }
    if (url.includes("/pages")) {
      return new Response(JSON.stringify(pages), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  });

  const { hook } = memoryLocation({ path: "/az" });
  return render(
    React.createElement(
      WouterRouter,
      { hook },
      React.createElement(
        SettingsProvider,
        null,
        React.createElement(I18nProvider, { locale: "az" }, React.createElement(StorefrontFooter, { locale: "az" })),
      ),
    ),
  );
}

describe("StorefrontFooter", () => {
  it("renders only https:// social links and omits non-https or empty schemes", async () => {
    const customSettings: SiteSettings = {
      ...DEFAULT_SETTINGS,
      updated_at: "2099-01-01T00:00:00Z",
      contact: {
        phone: "+994501112233",
        email: "",
        address: "",
        social_links: {
          instagram: "https://instagram.com/satio",
          facebook: "http://facebook.com/insecure",
          telegram: "javascript:alert(1)",
        },
      },
    };

    renderFooter(customSettings);
    const igLink = await screen.findByLabelText("Instagram");
    expect(igLink.getAttribute("href")).toBe("https://instagram.com/satio");
    expect(screen.queryByLabelText("Facebook")).toBeNull();
    expect(screen.queryByLabelText("Telegram")).toBeNull();
    expect(screen.getByText("+994501112233")).toBeTruthy();
  });

  it("omits the contact column entirely when all contact fields are empty", async () => {
    const emptyContact: SiteSettings = {
      ...DEFAULT_SETTINGS,
      updated_at: "2099-01-01T00:00:00Z",
      working_hours: { az: "", ru: "", en: "" },
      contact: { phone: "", email: "", address: "", social_links: {} },
    };

    renderFooter(emptyContact);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });
    expect(screen.queryByText("Əlaqə")).toBeNull();
  });
});
