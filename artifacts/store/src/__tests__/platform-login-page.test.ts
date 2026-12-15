// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor } from "@testing-library/react";
import PlatformLoginPage from "@/pages/platform/PlatformLoginPage";
import { I18nProvider } from "@/lib/i18n/context";

const mocks = vi.hoisted(() => ({
  fetchMock: vi.fn(),
  cpSignInWithPassword: vi.fn(),
  cpSignOut: vi.fn(),
  cpGetSession: vi.fn(),
  cpListFactors: vi.fn(),
  reloadSpy: vi.fn(),
}));

vi.mock("@/lib/platform/client", () => ({
  getControlPlaneClient: () => ({
    auth: {
      signInWithPassword: mocks.cpSignInWithPassword,
      signOut: mocks.cpSignOut,
      getSession: mocks.cpGetSession,
      mfa: { listFactors: mocks.cpListFactors },
    },
  }),
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  vi.clearAllMocks();
  document.body.className = "theme-d";
  vi.stubGlobal("fetch", mocks.fetchMock);
  mocks.cpGetSession.mockResolvedValue({ data: { session: null } });
  mocks.cpSignOut.mockResolvedValue({ error: null });
  mocks.cpListFactors.mockResolvedValue({ data: { totp: [] } });
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...window.location, reload: mocks.reloadSpy },
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.body.className = "";
});

describe("PlatformLoginPage (boards 70 & M26)", () => {
  it("shows generic failure screen when credentials fail without leaking which step failed", async () => {
    mocks.cpSignInWithPassword.mockResolvedValue({ error: { message: "Invalid login credentials" } });

    const { container } = render(
      React.createElement(I18nProvider, { locale: "az" }, React.createElement(PlatformLoginPage)),
    );

    fireEvent.change(container.querySelector('input[name="email"]') as HTMLInputElement, {
      target: { value: "owner@satio.website" },
    });
    const pw = container.querySelector('input[name="password"]') as HTMLInputElement;
    fireEvent.change(pw, { target: { value: "bad" } });
    fireEvent.submit(pw.closest("form") as HTMLFormElement);

    await screen.findByText("Giriş mümkün olmadı");
    fireEvent.click(screen.getByRole("button", { name: "Yenidən başla" }));
    await screen.findByText("Platforma idarəsi");
  });

  it("enrolls authenticator with QR and grouped manual key on first sign-in", async () => {
    mocks.cpSignInWithPassword.mockResolvedValue({ error: null });
    mocks.cpListFactors.mockResolvedValue({ data: { totp: [] } });
    mocks.cpGetSession
      .mockResolvedValueOnce({ data: { session: null } })
      .mockResolvedValue({ data: { session: { access_token: "cp-tok" } } });
    mocks.fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url);
      if (u.includes("/platform/auth/login")) return jsonResponse({ data: { session_id: "s-1" } }, 200);
      if (u.includes("/platform/auth/mfa/enroll")) {
        return jsonResponse({
          data: { factor_id: "f-1", totp: { qr_code: "data:image/svg+xml;utf-8,<svg/>", secret: "JBSWY3DPEHPK3PXP" } },
        }, 200);
      }
      if (u.includes("/platform/auth/mfa/verify")) return jsonResponse({ data: { verified: true } }, 200);
      return jsonResponse({}, 404);
    });

    const { container } = render(
      React.createElement(I18nProvider, { locale: "az" }, React.createElement(PlatformLoginPage)),
    );

    fireEvent.change(container.querySelector('input[name="email"]') as HTMLInputElement, {
      target: { value: "owner@satio.website" },
    });
    const pw = container.querySelector('input[name="password"]') as HTMLInputElement;
    fireEvent.change(pw, { target: { value: "secret" } });
    fireEvent.submit(pw.closest("form") as HTMLFormElement);

    await screen.findByText("Authenticator qoşun");
    expect(screen.getByText("JBSW Y3DP EHPK 3PXP")).toBeTruthy();

    fireEvent.change(screen.getByTestId("platform-code"), { target: { value: "123456" } });
    fireEvent.submit(screen.getByTestId("platform-code").closest("form") as HTMLFormElement);

    await waitFor(() => expect(mocks.reloadSpy).toHaveBeenCalledTimes(1));
  });

  it("resumes at TOTP screen with session-expired notice when Auth session outlived server session", async () => {
    mocks.cpGetSession.mockResolvedValue({ data: { session: { access_token: "cp-tok" } } });
    mocks.cpListFactors.mockResolvedValue({ data: { totp: [{ id: "f-verified" }] } });
    mocks.fetchMock.mockResolvedValue(jsonResponse({ data: { session_id: "s-2" } }, 200));

    render(React.createElement(I18nProvider, { locale: "az" }, React.createElement(PlatformLoginPage)));

    await screen.findByText("Authenticator kodu");
    expect(screen.getByText("Sessiya bitdi (8 saat və ya 15 dəqiqə hərəkətsizlik). Yenidən daxil olun.")).toBeTruthy();

    fireEvent.change(screen.getByTestId("platform-code"), { target: { value: "654321" } });
    fireEvent.submit(screen.getByTestId("platform-code").closest("form") as HTMLFormElement);

    await waitFor(() => expect(mocks.reloadSpy).toHaveBeenCalledTimes(1));
  });
});
