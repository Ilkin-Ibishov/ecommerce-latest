// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import AdminSetupPage, { bootstrapErrorKey } from "@/pages/admin/AdminSetupPage";

const mocks = vi.hoisted(() => ({
  fetchMock: vi.fn(),
  navigateSpy: vi.fn(),
}));

vi.mock("wouter", () => ({
  useLocation: () => ["/admin/setup", mocks.navigateSpy],
}));

vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => `translated:${k}`, locale: "en" }),
  I18nProvider: ({ children }: { children: React.ReactNode }) => children,
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", mocks.fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CNT-002: AdminSetupPage bootstrap secret input and translated errors", () => {
  it("renders an empty password input for the bootstrap secret and toggles visibility", () => {
    const { container } = render(React.createElement(AdminSetupPage));
    const secretInput = container.querySelector('input[name="secret"]') as HTMLInputElement;
    expect(secretInput).toBeTruthy();
    expect(secretInput.type).toBe("password");
    expect(secretInput.value).toBe("");
    expect(secretInput.required).toBe(true);

    const toggleBtn = container.querySelector('button[aria-pressed]') as HTMLButtonElement;
    expect(toggleBtn).toBeTruthy();
    expect(toggleBtn.getAttribute("aria-pressed")).toBe("false");
    expect(toggleBtn.getAttribute("aria-label")).not.toBe("translated:Admin.Coupons.labelCode");

    fireEvent.click(toggleBtn);
    expect(secretInput.type).toBe("text");
    expect(toggleBtn.getAttribute("aria-pressed")).toBe("true");

    // Whitespace-only values keep submit disabled (no silent no-op)
    const submitBtn = container.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(true);
    fireEvent.change(container.querySelector('input[name="phone"]') as HTMLInputElement, {
      target: { value: "   " },
    });
    fireEvent.change(secretInput, { target: { value: "   " } });
    expect(submitBtn.disabled).toBe(true);
  });

  it("sends phone, name, and exact user-entered secret to POST /bootstrap/admin and shows translated success", async () => {
    mocks.fetchMock.mockResolvedValueOnce(
      jsonResponse({ ok: true, message: "Admin account created. You can now sign in." }, 200),
    );

    const { container } = render(React.createElement(AdminSetupPage));
    const phoneInput = container.querySelector('input[name="phone"]') as HTMLInputElement;
    const nameInput = container.querySelector('input[name="name"]') as HTMLInputElement;
    const secretInput = container.querySelector('input[name="secret"]') as HTMLInputElement;

    fireEvent.change(phoneInput, { target: { value: " +994501234567 " } });
    fireEvent.change(nameInput, { target: { value: " Store Owner " } });
    fireEvent.change(secretInput, { target: { value: " test-runtime-secret " } });
    fireEvent.submit(container.querySelector("form") as HTMLFormElement);

    await waitFor(() => {
      expect(mocks.fetchMock).toHaveBeenCalledTimes(1);
    });

    const [url, init] = mocks.fetchMock.mock.calls[0] as [string, RequestInit];
    expect(String(url)).toMatch(/\/bootstrap\/admin$/);
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      phone: "+994501234567",
      name: "Store Owner",
      secret: " test-runtime-secret ",
    });

    await screen.findByText("translated:Admin.Setup.successFallback");
    // Must not render raw server English string
    expect(screen.queryByText("Admin account created. You can now sign in.")).toBeNull();
  });

  it("translates 403 Forbidden and invalid_phone responses instead of rendering raw server strings", async () => {
    mocks.fetchMock.mockResolvedValueOnce(jsonResponse({ error: "Forbidden" }, 403));

    const { container } = render(React.createElement(AdminSetupPage));
    fireEvent.change(container.querySelector('input[name="phone"]') as HTMLInputElement, {
      target: { value: "+994501234567" },
    });
    fireEvent.change(container.querySelector('input[name="secret"]') as HTMLInputElement, {
      target: { value: "wrong-secret" },
    });
    fireEvent.submit(container.querySelector("form") as HTMLFormElement);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("translated:Admin.Counter.notAllowed");
    expect(alert.textContent).not.toBe("Forbidden");

    // Now test invalid_phone
    mocks.fetchMock.mockResolvedValueOnce(jsonResponse({ error: "invalid_phone" }, 400));
    fireEvent.submit(container.querySelector("form") as HTMLFormElement);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toBe("translated:Admin.Users.error.invalid_phone");
    });
    expect(screen.getByRole("alert").textContent).not.toBe("invalid_phone");
  });

  it("maps known server error codes via bootstrapErrorKey", () => {
    expect(bootstrapErrorKey("Forbidden", 403)).toBe("Admin.Counter.notAllowed");
    expect(bootstrapErrorKey("invalid_phone", 400)).toBe("Admin.Users.error.invalid_phone");
    expect(bootstrapErrorKey("phone_reserved", 400)).toBe("Admin.Users.error.phone_reserved");
    expect(bootstrapErrorKey("bootstrap_disabled", 403)).toBe("Admin.Setup.description");
    expect(bootstrapErrorKey("unknown_error", 500)).toBe("Admin.Setup.errorFallback");
  });
});
