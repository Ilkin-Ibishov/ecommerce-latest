const DEFAULT_THEME = "#0F766E";
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const HSL_COLOR = /^(\d{1,3}(?:\.\d+)?)\s+(\d{1,3}(?:\.\d+)?)%\s+(\d{1,3}(?:\.\d+)?)%$/;

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function toHex(n: number): string {
  return Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");
}

/** Converts an HSL triple (`"175 77% 26%"`) from `site_settings.colors.primary` to `#rrggbb`. */
export function hslToHex(hsl: string | null | undefined, fallback: string = DEFAULT_THEME): string {
  if (!hsl) return fallback;
  const trimmed = hsl.trim();
  if (HEX_COLOR.test(trimmed)) return trimmed;
  const match = HSL_COLOR.exec(trimmed);
  if (!match) return fallback;

  const h = (((Number(match[1]) % 360) + 360) % 360) / 360;
  const s = Math.max(0, Math.min(100, Number(match[2]))) / 100;
  const l = Math.max(0, Math.min(100, Number(match[3]))) / 100;

  if (s === 0) {
    const v = toHex(l * 255);
    return `#${v}${v}${v}`;
  }

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2rgb = (t: number) => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return `#${toHex(hue2rgb(h + 1 / 3) * 255)}${toHex(hue2rgb(h) * 255)}${toHex(hue2rgb(h - 1 / 3) * 255)}`;
}

export function pickStoreName(
  storeName: Record<string, string> | null | undefined,
  slug: string,
): string {
  const candidates = [storeName?.az, storeName?.ru, storeName?.en, slug, "Satio"];
  for (const c of candidates) {
    if (typeof c === "string" && c.trim().length > 0) return c.trim();
  }
  return "Satio";
}

export function safeHttpsUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Picks the squarest brand asset for the store's PWA app icon (favicon first, then logo). */
export function pickStoreIconUrl(input: {
  faviconUrl?: string | null;
  logoUrl?: string | null;
}): string | null {
  return safeHttpsUrl(input.faviconUrl) ?? safeHttpsUrl(input.logoUrl);
}

export interface ManifestIcon {
  src: string;
  sizes: string;
  type?: string;
  purpose: "any" | "maskable";
}

export interface StoreWebManifest {
  name: string;
  short_name: string;
  start_url: string;
  display: "standalone";
  orientation: "portrait";
  background_color: string;
  theme_color: string;
  lang: string;
  icons: ManifestIcon[];
  categories: string[];
}

export function buildStoreManifest(input: {
  name: string;
  logoUrl?: string | null;
  faviconUrl?: string | null;
  themeColor: string;
}): StoreWebManifest {
  const cleanName = input.name.trim() || "Satio";
  const shortName = cleanName.length > 12 ? cleanName.slice(0, 12).trim() : cleanName;
  const themeColor = HEX_COLOR.test(input.themeColor) ? input.themeColor : DEFAULT_THEME;

  // Serve same-origin PNGs with explicit 192x192 & 512x512 dimensions so Android WebAPK,
  // Desktop Chrome, and Safari always recognize and display the store's icon.
  const icons: ManifestIcon[] = [
    { src: "/pwa-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/pwa-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/pwa-icon-192-maskable.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
    { src: "/pwa-icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ];

  return {
    name: cleanName,
    short_name: shortName,
    start_url: "/az",
    display: "standalone",
    orientation: "portrait",
    background_color: "#ffffff",
    theme_color: themeColor,
    lang: "az",
    icons,
    categories: ["shopping", "lifestyle"],
  };
}

/** Generates a crisp initial-letter SVG icon so a shop without a logo never installs blank. */
export function buildFallbackIconSvg(input: {
  name: string;
  themeColor: string;
  maskable: boolean;
}): string {
  const bg = HEX_COLOR.test(input.themeColor) ? input.themeColor : DEFAULT_THEME;
  const trimmed = input.name.trim() || "S";
  const initial = Array.from(trimmed)[0]?.toUpperCase() || "S";
  const rect = input.maskable
    ? `<rect width="512" height="512" fill="${bg}"/>`
    : `<rect width="512" height="512" rx="96" fill="${bg}"/>`;
  const fontSize = input.maskable ? 210 : 256;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="${escapeXml(trimmed)}">`,
    rect,
    `<text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="Inter, system-ui, sans-serif" font-size="${fontSize}" font-weight="700">${escapeXml(initial)}</text>`,
    `</svg>`,
  ].join("");
}
