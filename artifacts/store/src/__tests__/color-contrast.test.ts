// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import {
  DEFAULT_TEXT_COLOR,
  hasSufficientContrast,
  hslContrastRatio,
  hslToRgb,
  parseHsl,
  relativeLuminance,
} from "@workspace/color-contrast";
import { validateColors } from "../../../api-server/src/routes/site-settings";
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

describe("MB-01/AD-06: @workspace/color-contrast & site-settings contrast validation", () => {
  it("computes accurate WCAG contrast ratios for HSL strings", () => {
    expect(parseHsl("0 0% 100%")).toEqual({ h: 0, s: 0, l: 100 });
    expect(parseHsl("bad")).toBeNull();
    expect(hslToRgb(0, 0, 100)).toEqual([1, 1, 1]);
    expect(relativeLuminance([0, 0, 0])).toBe(0);
    expect(relativeLuminance([1, 1, 1])).toBe(1);

    expect(hslContrastRatio("0 0% 0%", "0 0% 100%")).toBeCloseTo(21, 5);
    expect(hslContrastRatio("0 0% 100%", "0 0% 100%")).toBeCloseTo(1, 5);
    expect(hslContrastRatio(DEFAULT_TEXT_COLOR, "0 0% 100%")).toBeGreaterThan(15);
    expect(hslContrastRatio("bad", "0 0% 100%")).toBeNull();

    expect(hasSufficientContrast("0 0% 45%", "0 0% 100%", 4.5)).toBe(true);
    expect(hasSufficientContrast("0 0% 50%", "0 0% 100%", 4.5)).toBe(false);
  });

  it("api validateColors rejects text vs background contrast below 4.5:1", () => {
    const errors = validateColors({
      ...DEFAULT_SETTINGS.colors,
      background: "0 0% 100%",
      text: "0 0% 60%",
    });
    expect(errors).not.toBeNull();
    expect(errors!["colors.text"]).toBeDefined();

    expect(validateColors(DEFAULT_SETTINGS.colors)).toBeNull();
  });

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
