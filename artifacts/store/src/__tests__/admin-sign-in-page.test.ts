// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, screen, cleanup, waitFor } from "@testing-library/react";
import { AdminSignInPage } from "@/pages/admin/admin-layout/AdminSignInPage";
import { I18nProvider } from "@/lib/i18n/context";
import { jsonResponse } from "@/__tests__/helpers/http";

const mocks = vi.hoisted(() => ({
  fetchMock: vi.fn(),
  setSessionSpy: vi.fn(),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth: { setSession: mocks.setSessionSpy } }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  document.body.className = "theme-d";
  vi.stubGlobal("fetch", mocks.fetchMock);
  mocks.setSessionSpy.mockResolvedValue({ data: {}, error: null });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.body.className = "";
});

describe("AdminSignInPage (boards 69 & M25)", () => {
  it("renders store badge, Satio wordmark, password toggle, and signs in straight to panel", async () => {
    const onSuccess = vi.fn();
    mocks.fetchMock.mockResolvedValue(jsonResponse({ access_token: "at", refresh_token: "rt" }, 200));

    const { container } = render(
      React.createElement(I18nProvider, {
        locale: "az",
        children: React.createElement(AdminSignInPage, {
          bootstrapAvailable: false,
          storeName: "Gül Dükanı",
          onLoginSuccess: onSuccess,
        }),
      }),
    );

    expect(screen.getByText("Gül Dükanı · admin")).toBeTruthy();
    expect(screen.getAllByRole("img", { name: "satio" }).length).toBeGreaterThanOrEqual(1);

    const pwInput = container.querySelector('input[name="password"]') as HTMLInputElement;
    expect(pwInput.type).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: "Parolu göstər" }));
    expect(pwInput.type).toBe("text");

    fireEvent.change(container.querySelector('input[name="phone"]') as HTMLInputElement, { target: { value: "+994504121234" } });
    fireEvent.change(pwInput, { target: { value: "Satio-Pass-1" } });
    fireEvent.submit(pwInput.closest("form") as HTMLFormElement);

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(mocks.setSessionSpy).toHaveBeenCalledWith({ access_token: "at", refresh_token: "rt" });
  });

  it("shows generic error on 401 and switches to wait screen on 429 throttle", async () => {
    mocks.fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: "invalid_credentials" }, 401))
      .mockResolvedValueOnce(jsonResponse({ error: "too_many_attempts", retry_after: 900 }, 429));

    const { container } = render(
      React.createElement(I18nProvider, { locale: "az", children: React.createElement(AdminSignInPage, { bootstrapAvailable: false, onLoginSuccess: vi.fn() }) }),
    );

    const phone = container.querySelector('input[name="phone"]') as HTMLInputElement;
    const pw = container.querySelector('input[name="password"]') as HTMLInputElement;
    fireEvent.change(phone, { target: { value: "+994504121234" } });
    fireEvent.change(pw, { target: { value: "wrong" } });
    fireEvent.submit(pw.closest("form") as HTMLFormElement);

    await screen.findByText("Nömrə və ya parol səhvdir.");

    fireEvent.submit(pw.closest("form") as HTMLFormElement);
    await screen.findByText("Bir az gözləyin");
    expect(screen.getByText(/15 dəqiqə sonra/)).toBeTruthy();
  });

  it("handles first-time phone prompt -> OTP + new password flow and session expired banner", async () => {
    const onSuccess = vi.fn();
    mocks.fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url);
      if (u.includes("/auth/otp/request")) return jsonResponse({ success: true }, 200);
      if (u.includes("/auth/otp/verify")) return jsonResponse({ access_token: "at2", refresh_token: "rt2" }, 200);
      return jsonResponse({}, 200);
    });

    const { container } = render(
      React.createElement(I18nProvider, {
        locale: "az",
        children: React.createElement(AdminSignInPage, {
          bootstrapAvailable: false,
          expired: true,
          onLoginSuccess: onSuccess,
        }),
      }),
    );

    expect(screen.getByText("Sessiya bitdi. Təhlükəsizlik üçün yenidən daxil olun.")).toBeTruthy();
    fireEvent.click(screen.getByTestId("login-first"));

    await screen.findByText("İlk giriş");
    const phoneInput = container.querySelector('input[name="phone"]') as HTMLInputElement;
    fireEvent.change(phoneInput, { target: { value: "+994504121234" } });
    fireEvent.submit(phoneInput.closest("form") as HTMLFormElement);

    await screen.findByText("Parolunuzu təyin edin");
    const codeInput = screen.getByTestId("login-code") as HTMLInputElement;
    const newPwInput = container.querySelector('input[name="new-password"]') as HTMLInputElement;
    fireEvent.change(codeInput, { target: { value: "654321" } });
    fireEvent.change(newPwInput, { target: { value: "Valid-Pass-9" } });
    fireEvent.submit(newPwInput.closest("form") as HTMLFormElement);

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
  });

  it("renders AZ/RU language switcher on admin login, switches to RU, and persists preference", () => {
    localStorage.setItem("admin-locale", "az");
    const onChangeLocale = vi.fn((next: string) => {
      localStorage.setItem("admin-locale", next);
    });

    function Harness() {
      const [loc, setLoc] = React.useState("az");
      return React.createElement(I18nProvider, {
        locale: loc,
        children: React.createElement(AdminSignInPage, {
          bootstrapAvailable: false,
          adminLocale: loc,
          onChangeLocale: (next: string) => {
            onChangeLocale(next);
            setLoc(next);
          },
          onLoginSuccess: vi.fn(),
        }),
      });
    }

    render(React.createElement(Harness));

    const azBtn = screen.getByRole("button", { name: /Azərbaycan/ });
    const ruBtn = screen.getByRole("button", { name: /Rus/ });
    expect(azBtn.getAttribute("aria-pressed")).toBe("true");
    expect(ruBtn.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByText("EN")).toBeNull();

    fireEvent.click(ruBtn);

    expect(onChangeLocale).toHaveBeenCalledWith("ru");
    expect(localStorage.getItem("admin-locale")).toBe("ru");
    expect(screen.getByRole("button", { name: /Русский/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Касса, склад и витрина в одном месте.")).toBeTruthy();
  });
});
