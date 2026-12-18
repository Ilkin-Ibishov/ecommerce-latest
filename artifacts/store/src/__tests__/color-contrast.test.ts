// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import { validateSettings } from "@/pages/admin/settings/validate-settings";
import { DEFAULT_SETTINGS } from "@/lib/settings/context";
import AdminSettingsPage from "@/pages/admin/SettingsPage";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
}));

vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetchSpy }));
vi.mock("@/lib/i18n/context", () => ({
  useI18n: () => ({ t: (k: string) => k, locale: "en" }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  global.fetch = vi.fn().mockResolvedValue(
    new Response(JSON.stringify(DEFAULT_SETTINGS), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  ) as unknown as typeof fetch;
});

afterEach(() => cleanup());

describe("MB-01/AD-06: AdminSettingsPage contrast validation", () => {
  it("validateSettings rejects low-contrast colors and returns colors.text error", () => {
    const errors = validateSettings(
      {
        ...DEFAULT_SETTINGS,
        colors: { ...DEFAULT_SETTINGS.colors, background: "0 0% 100%", text: "0 0% 80%" },
      },
      {
        primary: "2657d9",
        secondary: "29303d",
        accent: "e7b108",
        background: "ffffff",
        text: "cccccc",
        muted: "8f96a3",
      },
    );
    expect(errors["colors.text"]).toBeDefined();
  });

  it("AdminSettingsPage shows localized inline error and blocks save when contrast < 4.5:1", async () => {
    render(React.createElement(AdminSettingsPage));

    const textInput = await screen.findByLabelText("Admin.Settings.color_text");
    fireEvent.change(textInput, { target: { value: "eeeeee" } });
    fireEvent.click(screen.getByRole("button", { name: "Admin.Settings.saveChanges" }));

    await waitFor(() => {
      const alert = screen.getByRole("alert");
      expect(alert.textContent).toContain("Admin.Settings.lowTextContrast");
      const errId = textInput.getAttribute("aria-describedby");
      expect(errId).toBeTruthy();
      expect(document.getElementById(errId!)?.textContent).toContain("Admin.Settings.lowTextContrast");
    });
    expect(mocks.adminFetchSpy).not.toHaveBeenCalled();
  });
});
