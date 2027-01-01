// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, fireEvent, waitFor, screen, cleanup } from "@testing-library/react";
import { hslToRgb, MIN_CONTRAST_SAVE, parseHsl, relativeLuminance } from "@workspace/color-contrast";
import { validateSettings } from "@/pages/admin/settings/validate-settings";
import { DEFAULT_SETTINGS } from "@/lib/settings/context";
import AdminSettingsPage from "@/pages/admin/SettingsPage";

const mocks = vi.hoisted(() => ({
  adminFetchSpy: vi.fn(),
}));

vi.mock("@/lib/admin-fetch", () => ({ adminFetch: mocks.adminFetchSpy }));
vi.mock("@/lib/i18n/context");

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

function compositeOver(
  fg: [number, number, number],
  bg: [number, number, number],
  alpha: number,
): [number, number, number] {
  return [
    alpha * fg[0] + (1 - alpha) * bg[0],
    alpha * fg[1] + (1 - alpha) * bg[1],
    alpha * fg[2] + (1 - alpha) * bg[2],
  ];
}

function contrastRatioRgb(a: [number, number, number], b: [number, number, number]): number {
  const lumA = relativeLuminance(a);
  const lumB = relativeLuminance(b);
  return (Math.max(lumA, lumB) + 0.05) / (Math.min(lumA, lumB) + 0.05);
}

describe("#801: tinted warning chip contrast on bayram theme", () => {
  it("ProductDetail deal-of-day chip uses text-warning-text on bg-warning/10 (not text-warning)", () => {
    const src = readFileSync(
      resolve(__dirname, "../components/storefront/ProductDetail.tsx"),
      "utf8",
    );
    const dealChipLine = src
      .split(/\r?\n/)
      .find((line) => line.includes("bg-warning/10"));
    expect(dealChipLine).toBeDefined();
    expect(dealChipLine).toContain("text-warning-text");
    expect(dealChipLine).not.toMatch(/\btext-warning\b(?!-)/);
  });

  it("--warning-text on bg-warning/10 over bayram ground (#FBF7F2) passes WCAG AA (>= 4.5:1)", () => {
    const css = readFileSync(resolve(__dirname, "../index.css"), "utf8");
    const themeDBlock = css.match(/body\.theme-d\s*\{([\s\S]*?)\}/)?.[1];
    const bayramBlock = css.match(/body\.theme-d\.theme-bayram\s*\{([\s\S]*?)\}/)?.[1];
    expect(themeDBlock).toBeDefined();
    expect(bayramBlock).toBeDefined();

    const warningHsl = parseHsl(themeDBlock!.match(/--warning:\s*([^;]+);/)?.[1]);
    const warningTextHsl = parseHsl(themeDBlock!.match(/--warning-text:\s*([^;]+);/)?.[1]);
    const bayramBgHsl = parseHsl(bayramBlock!.match(/--background:\s*([^;]+);/)?.[1]);
    expect(warningHsl).not.toBeNull();
    expect(warningTextHsl).not.toBeNull();
    expect(bayramBgHsl).not.toBeNull();

    const warningRgb = hslToRgb(warningHsl!.h, warningHsl!.s, warningHsl!.l);
    const warningTextRgb = hslToRgb(warningTextHsl!.h, warningTextHsl!.s, warningTextHsl!.l);
    const bayramBgRgb = hslToRgb(bayramBgHsl!.h, bayramBgHsl!.s, bayramBgHsl!.l);
    const chipBgRgb = compositeOver(warningRgb, bayramBgRgb, 0.1);

    expect(contrastRatioRgb(warningRgb, chipBgRgb)).toBeLessThan(MIN_CONTRAST_SAVE);
    expect(contrastRatioRgb(warningTextRgb, chipBgRgb)).toBeGreaterThanOrEqual(MIN_CONTRAST_SAVE);
  });
});
