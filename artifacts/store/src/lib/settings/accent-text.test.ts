/** The accent may fill surfaces, but accent-coloured text must always be readable. */
import { describe, it, expect } from "vitest";
import { hslContrastRatio } from "@workspace/color-contrast";
import { pickAccentText, MIN_CONTRAST_TEXT } from "./theme-engine";

const WHITE = "0 0% 100%";
const INK = "222 47% 11%";

describe("pickAccentText", () => {
  it("falls back to ink for a yellow accent on white (about 1.6:1)", () => {
    expect(pickAccentText("47 100% 50%", WHITE, INK)).toBe(INK);
  });

  it("keeps a dark accent that is readable on white", () => {
    expect(pickAccentText("220 70% 35%", WHITE, INK)).toBe("220 70% 35%");
  });

  it("falls back to ink for invalid input", () => {
    expect(pickAccentText("not hsl", WHITE, INK)).toBe(INK);
    expect(pickAccentText("220 70% 35%", "bad", INK)).toBe(INK);
  });

  it("never returns a colour below the minimum contrast unless it is the ink", () => {
    for (let h = 0; h < 360; h += 30) {
      for (const l of [20, 40, 50, 60, 80]) {
        const primary = `${h} 80% ${l}%`;
        const picked = pickAccentText(primary, WHITE, INK);
        if (picked === primary) {
          expect(hslContrastRatio(primary, WHITE) ?? 0).toBeGreaterThanOrEqual(MIN_CONTRAST_TEXT);
        } else {
          expect(picked).toBe(INK);
        }
      }
    }
  });
});
