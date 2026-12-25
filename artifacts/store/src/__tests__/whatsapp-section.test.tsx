// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, cleanup, act, screen, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({
  adminFetch: vi.fn(),
}));

vi.mock("@/lib/admin-fetch", () => ({
  adminFetch: mocks.adminFetch,
}));

const i18nValue = { t: (k: string) => k, locale: "en" };

vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => i18nValue,
}));

import WhatsAppSection from "@/pages/admin/settings/WhatsAppSection";

function jsonResponse(body: unknown, ok = true): Response {
  return {
    ok,
    status: ok ? 200 : 500,
    json: async () => body,
  } as Response;
}

describe("WhatsAppSection Evolution QR flow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it("renders QR pairing button without manual UltraMsg form and polls until connected", async () => {
    let statusCalls = 0;
    mocks.adminFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/usage")) return jsonResponse({ rows: [] });
      if (url.endsWith("/connect") && init?.method === "POST") {
        return jsonResponse({ status: "connecting", qr_base64: "UVJfREFUQV8xMjM=" });
      }
      statusCalls++;
      if (statusCalls >= 2) {
        return jsonResponse({
          configured: true,
          provider: "evolution",
          status: "connected",
          sender_phone: "+994501234567",
          platform_fallback: true,
          evolution_enabled: true,
        });
      }
      return jsonResponse({ configured: false, platform_fallback: true, evolution_enabled: true });
    });

    vi.useFakeTimers();
    render(<WhatsAppSection />);
    await act(async () => { await Promise.resolve(); });

    expect(screen.queryByLabelText("Admin.Settings.whatsappInstance")).toBeNull();
    const connectBtn = screen.getByRole("button", { name: "Admin.Settings.whatsappConnect" });

    await act(async () => {
      fireEvent.click(connectBtn);
      await Promise.resolve();
    });

    const img = screen.getByAltText("Admin.Settings.whatsappQrAlt") as HTMLImageElement;
    expect(img.src).toBe("data:image/png;base64,UVJfREFUQV8xMjM=");
    expect(img.className).toContain("ph-no-capture");
    expect(img.getAttribute("data-ph-block")).not.toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_100);
    });

    expect(screen.getByText("+994501234567")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Admin.Settings.whatsappTest" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Admin.Settings.whatsappRemove" })).toBeTruthy();
  });

  it("expires QR after 90 seconds and offers refresh button", async () => {
    mocks.adminFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/usage")) return jsonResponse({ rows: [] });
      if (url.endsWith("/connect") && init?.method === "POST") {
        return jsonResponse({ status: "connecting", qr_base64: "UVJfVElNRU9VVA==" });
      }
      return jsonResponse({ configured: false, status: "connecting", platform_fallback: true, evolution_enabled: true });
    });

    vi.useFakeTimers();
    render(<WhatsAppSection />);
    await act(async () => { await Promise.resolve(); });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Admin.Settings.whatsappConnect" }));
      await Promise.resolve();
    });
    expect(screen.getByAltText("Admin.Settings.whatsappQrAlt")).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(90_000);
    });

    expect(screen.getByText("Admin.Settings.whatsappQrExpired")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Admin.Settings.whatsappRefreshQr" })).toBeTruthy();
  });

  it("shows disconnected warning banner and confirms before disconnecting", async () => {
    mocks.adminFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/usage")) return jsonResponse({ rows: [] });
      if (init?.method === "DELETE") return jsonResponse({ success: true });
      return jsonResponse({
        configured: false,
        provider: "evolution",
        status: "disconnected",
        platform_fallback: true,
        evolution_enabled: true,
      });
    });

    render(<WhatsAppSection />);
    await waitFor(() => expect(screen.getByText("Admin.Settings.whatsappDisconnectedTitle")).toBeTruthy());
    expect(screen.getByText("Admin.Settings.whatsappDisconnectedFallback")).toBeTruthy();

    // Now test connected + confirm dialog disconnect
    mocks.adminFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/usage")) return jsonResponse({ rows: [] });
      if (init?.method === "DELETE") return jsonResponse({ success: true });
      return jsonResponse({
        configured: true,
        provider: "evolution",
        status: "connected",
        sender_phone: "+994501234567",
        platform_fallback: true,
        evolution_enabled: true,
      });
    });

    cleanup();
    render(<WhatsAppSection />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Admin.Settings.whatsappRemove" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Admin.Settings.whatsappRemove" }));

    expect(screen.getByText("Admin.Settings.whatsappDisconnectTitle")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Admin.Common.confirm" }));

    await waitFor(() =>
      expect(mocks.adminFetch).toHaveBeenCalledWith(expect.stringContaining("/admin/settings/whatsapp"), { method: "DELETE" }),
    );
  });

  it("shows an error when connect returns connecting without a QR code", async () => {
    mocks.adminFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/usage")) return jsonResponse({ rows: [] });
      if (url.endsWith("/connect") && init?.method === "POST") {
        return jsonResponse({ status: "connecting", qr_base64: null });
      }
      return jsonResponse({ configured: false, platform_fallback: true, evolution_enabled: true });
    });

    render(<WhatsAppSection />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Admin.Settings.whatsappConnect" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Admin.Settings.whatsappConnect" }));

    await waitFor(() => expect(screen.getByText("Admin.Settings.saveFailed")).toBeTruthy());
  });
});
