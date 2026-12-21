/**
 * Unit tests for ThemeEngine module.
 *
 * Tests HSL validation, color application, font application, and the combined
 * applyTheme function. Uses a minimal DOM mock since tests run in node env.
 *
 * Validates: Requirements 3.1, 3.3, 3.6
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { isValidHsl, applyColors, applyFonts, applyTheme } from "./theme-engine";
import type { ColorPalette, FontConfig } from "./context";

// ─── DOM Mock ────────────────────────────────────────────────────────────────

const styleProps = new Map<string, string>();
const mockStyle = {
  setProperty: vi.fn((name: string, value: string) => {
    styleProps.set(name, value);
  }),
};

beforeEach(() => {
  styleProps.clear();
  mockStyle.setProperty.mockClear();

  // Mock document.documentElement
  Object.defineProperty(global, "document", {
    value: {
      documentElement: {
        style: mockStyle,
      },
    },
    writable: true,
    configurable: true,
  });
});

// ─── isValidHsl Tests ────────────────────────────────────────────────────────

describe("isValidHsl (edge formats)", () => {
  it("accepts decimal values and rejects non-HSL strings and non-strings", () => {
    expect(isValidHsl("220.5 70.5% 50.5%")).toBe(true);
    expect(isValidHsl("0.1 0.1% 0.1%")).toBe(true);
    for (const bad of ["", "red", "220 70 50", "220 70% 50", "hsl(220, 70%, 50%)", "220,70%,50%"]) {
      expect(isValidHsl(bad)).toBe(false);
    }
    expect(isValidHsl(null as unknown as string)).toBe(false);
    expect(isValidHsl(undefined as unknown as string)).toBe(false);
    expect(isValidHsl(123 as unknown as string)).toBe(false);
  });
});

// ─── applyColors Tests ───────────────────────────────────────────────────────

describe("applyColors", () => {
  const validPalette: ColorPalette = {
    primary: "220 70% 50%",
    secondary: "220 20% 20%",
    accent: "45 93% 47%",
    background: "0 0% 100%",
    text: "220 20% 10%",
    muted: "220 10% 60%",
  };

  it("skips invalid colors without affecting valid ones", () => {
    applyColors({
      ...validPalette,
      secondary: "999 20% 20%",
      text: "220 200% 10%",
    });
    expect(styleProps.get("--primary")).toBe("220 70% 50%");
    expect(styleProps.has("--secondary")).toBe(false);
    expect(styleProps.get("--accent")).toBe("45 93% 47%");
    expect(styleProps.has("--foreground")).toBe(false);
  });

  it("keeps stored text color when contrast against background is at least 3:1", () => {
    applyColors({
      ...validPalette,
      background: "0 0% 100%",
      text: "0 0% 50%", // ~3.95:1 contrast (>= 3:1)
    });
    expect(styleProps.get("--foreground")).toBe("0 0% 50%");
  });
});

// ─── applyFonts Tests ────────────────────────────────────────────────────────

describe("applyFonts", () => {
  it("sets font CSS custom properties for valid fonts", () => {
    const fonts: FontConfig = { heading: "Playfair Display", body: "Inter" };
    applyFonts(fonts);

    expect(styleProps.get("--app-font-sans")).toBe('"Inter", sans-serif');
    expect(styleProps.get("--app-font-serif")).toBe('"Playfair Display", serif');
  });

  it("skips empty font values", () => {
    const fonts: FontConfig = { heading: "", body: "" };
    applyFonts(fonts);

    expect(mockStyle.setProperty).not.toHaveBeenCalled();
  });

  it("skips whitespace-only font values", () => {
    const fonts: FontConfig = { heading: "   ", body: "   " };
    applyFonts(fonts);

    expect(mockStyle.setProperty).not.toHaveBeenCalled();
  });
});

// ─── applyTheme Tests ────────────────────────────────────────────────────────

describe("applyTheme", () => {
  it("applies both colors and fonts in one call", () => {
    const colors: ColorPalette = {
      primary: "220 70% 50%",
      secondary: "220 20% 20%",
      accent: "45 93% 47%",
      background: "0 0% 100%",
      text: "220 20% 10%",
      muted: "220 10% 60%",
    };
    const fonts: FontConfig = { heading: "Georgia", body: "Roboto" };

    applyTheme(colors, fonts);

    // Colors applied
    expect(styleProps.get("--primary")).toBe("220 70% 50%");
    expect(styleProps.get("--foreground")).toBe("220 20% 10%");
    // Fonts applied
    expect(styleProps.get("--app-font-sans")).toBe('"Roboto", sans-serif');
    expect(styleProps.get("--app-font-serif")).toBe('"Georgia", serif');
  });

  it("applies valid colors even when fonts are empty", () => {
    const colors: ColorPalette = {
      primary: "180 50% 50%",
      secondary: "200 30% 30%",
      accent: "60 80% 50%",
      background: "0 0% 100%",
      text: "0 0% 0%",
      muted: "0 0% 50%",
    };
    const fonts: FontConfig = { heading: "", body: "" };

    applyTheme(colors, fonts);

    expect(styleProps.get("--primary")).toBe("180 50% 50%");
    expect(styleProps.has("--app-font-sans")).toBe(false);
    expect(styleProps.has("--app-font-serif")).toBe(false);
  });
});

describe("pickOnColors", () => {
  it("uses light content on a dark surface", async () => {
    const { pickOnColors } = await import("./theme-engine");
    expect(pickOnColors("217 33% 17%").fg).toBe("0 0% 100%");
  });
  it("uses dark content on a light surface", async () => {
    const { pickOnColors } = await import("./theme-engine");
    expect(pickOnColors("210 40% 96%").fg).toBe("220 20% 10%");
  });
});
