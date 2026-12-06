export const DEFAULT_TEXT_COLOR = "220 20% 10%";
export const MIN_CONTRAST_SAVE = 4.5;
export const MIN_CONTRAST_RENDER = 3;

export interface ParsedHsl {
  h: number;
  s: number;
  l: number;
}

const HSL_PATTERN = /^(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%$/;

/** Parse an "H S% L%" string, returning null when invalid or out of range. */
export function parseHsl(value: unknown): ParsedHsl | null {
  if (typeof value !== "string") return null;
  const match = value.trim().match(HSL_PATTERN);
  if (!match) return null;
  const h = parseFloat(match[1]);
  const s = parseFloat(match[2]);
  const l = parseFloat(match[3]);
  if (h < 0 || h > 360 || s < 0 || s > 100 || l < 0 || l > 100) {
    return null;
  }
  return { h, s, l };
}

function hueToRgb(p: number, q: number, t: number): number {
  let tt = t;
  if (tt < 0) tt += 1;
  if (tt > 1) tt -= 1;
  if (tt < 1 / 6) return p + (q - p) * 6 * tt;
  if (tt < 1 / 2) return q;
  if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
  return p;
}

/** Convert HSL (H in 0..360, S in 0..100, L in 0..100) to normalized sRGB [0..1]. */
export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hNorm = ((h % 360) + 360) % 360 / 360;
  const sNorm = s / 100;
  const lNorm = l / 100;

  if (sNorm === 0) {
    return [lNorm, lNorm, lNorm];
  }

  const q = lNorm < 0.5 ? lNorm * (1 + sNorm) : lNorm + sNorm - lNorm * sNorm;
  const p = 2 * lNorm - q;
  return [
    hueToRgb(p, q, hNorm + 1 / 3),
    hueToRgb(p, q, hNorm),
    hueToRgb(p, q, hNorm - 1 / 3),
  ];
}

function linearizeChannel(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Compute WCAG 2.1 relative luminance for normalized sRGB [0..1]. */
export function relativeLuminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map(linearizeChannel);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Compute WCAG contrast ratio between two "H S% L%" strings, or null if either is invalid. */
export function hslContrastRatio(hslA: unknown, hslB: unknown): number | null {
  const a = parseHsl(hslA);
  const b = parseHsl(hslB);
  if (!a || !b) return null;
  const lumA = relativeLuminance(hslToRgb(a.h, a.s, a.l));
  const lumB = relativeLuminance(hslToRgb(b.h, b.s, b.l));
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Return true if both HSL colors are valid and meet at least `minRatio` contrast. */
export function hasSufficientContrast(
  fgHsl: unknown,
  bgHsl: unknown,
  minRatio = MIN_CONTRAST_SAVE,
): boolean {
  const ratio = hslContrastRatio(fgHsl, bgHsl);
  return ratio !== null && ratio >= minRatio;
}
