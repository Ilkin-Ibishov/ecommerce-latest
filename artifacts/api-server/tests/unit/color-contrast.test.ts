import { describe, it, expect } from "vitest";
import {
  DEFAULT_TEXT_COLOR,
  hasSufficientContrast,
  hslContrastRatio,
  hslToRgb,
  parseHsl,
  relativeLuminance,
} from "@workspace/color-contrast";
import { validateColors } from "../../src/routes/site-settings";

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
      primary: "221 83% 53%",
      secondary: "220 14% 20%",
      accent: "45 93% 47%",
      background: "0 0% 100%",
      text: "0 0% 60%",
      muted: "220 9% 60%",
    });
    expect(errors).not.toBeNull();
    expect(errors!["colors.text"]).toBeDefined();

    expect(validateColors({
      primary: "221 83% 53%",
      secondary: "220 14% 20%",
      accent: "45 93% 47%",
      background: "0 0% 100%",
      text: DEFAULT_TEXT_COLOR,
      muted: "220 9% 60%",
    })).toBeNull();
  });
});
