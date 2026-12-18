import { deflateSync } from "node:zlib";
import { detectMimeType, getImageDimensions } from "./asset-uploader";
import { getGlyphRows } from "./pwa-icon-glyphs";

const DEFAULT_THEME = "#0F766E";
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(type, 4, 4, "ascii");
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, 8 + data.length)), 8 + data.length);
  return chunk;
}

/** Encodes a raw RGBA pixel buffer into a valid PNG image buffer. */
export function encodeRgbaPng(width: number, height: number, rgba: Uint8Array): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 6; // RGBA

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    const srcStart = y * width * 4;
    raw.set(rgba.subarray(srcStart, srcStart + width * 4), y * stride + 1);
  }
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function parseHexColor(hex: string): [number, number, number] {
  const valid = HEX_COLOR.test(hex) ? hex : DEFAULT_THEME;
  return [parseInt(valid.slice(1, 3), 16), parseInt(valid.slice(3, 5), 16), parseInt(valid.slice(5, 7), 16)];
}

function sampleGlyph(rows: number[], gx: number, gy: number): number {
  const padX = gx * 7 - 1;
  const padY = gy * 9 - 1;
  const x0 = Math.floor(padX);
  const y0 = Math.floor(padY);
  const fx = padX - x0;
  const fy = padY - y0;
  const bit = (x: number, y: number): number =>
    x >= 0 && x < 5 && y >= 0 && y < 7 ? (rows[y] >> (4 - x)) & 1 : 0;
  const v00 = bit(x0, y0);
  const v10 = bit(x0 + 1, y0);
  const v01 = bit(x0, y0 + 1);
  const v11 = bit(x0 + 1, y0 + 1);
  const interp = (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
  const t = Math.max(0, Math.min(1, (interp - 0.38) / 0.24));
  return t * t * (3 - 2 * t);
}

/** Generates a crisp initial-letter PNG icon so a shop without a logo never installs blank. */
export function buildFallbackIconPng(input: {
  name: string;
  themeColor: string;
  size: number;
  maskable: boolean;
  opaque?: boolean;
}): Buffer {
  const size = Math.max(16, Math.min(512, Math.round(input.size)));
  const [r, g, b] = parseHexColor(input.themeColor);
  const trimmed = input.name.trim() || "S";
  const rawInitial = Array.from(trimmed)[0]?.toLocaleUpperCase("az") || "S";
  const rows = getGlyphRows(rawInitial);

  const rgba = new Uint8Array(size * size * 4);
  const solidSquare = input.maskable || input.opaque;
  const radius = size * (96 / 512);
  const boxScale = input.maskable ? 0.44 : 0.52;
  const boxH = size * boxScale;
  const boxW = boxH * (5 / 7);
  const boxLeft = (size - boxW) / 2;
  const boxTop = (size - boxH) / 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let bgAlpha = 1;
      if (!solidSquare) {
        const dx = Math.max(0, Math.max(radius - (x + 0.5), (x + 0.5) - (size - radius)));
        const dy = Math.max(0, Math.max(radius - (y + 0.5), (y + 0.5) - (size - radius)));
        const dist = Math.hypot(dx, dy) - radius;
        bgAlpha = Math.max(0, Math.min(1, 0.5 - dist));
      }
      let fg = 0;
      const gx = (x + 0.5 - boxLeft) / boxW;
      const gy = (y + 0.5 - boxTop) / boxH;
      if (gx >= 0 && gx <= 1 && gy >= 0 && gy <= 1) fg = sampleGlyph(rows, gx, gy);

      const idx = (y * size + x) * 4;
      rgba[idx] = Math.round(r + (255 - r) * fg);
      rgba[idx + 1] = Math.round(g + (255 - g) * fg);
      rgba[idx + 2] = Math.round(b + (255 - b) * fg);
      rgba[idx + 3] = Math.round(bgAlpha * 255);
    }
  }
  return encodeRgbaPng(size, size, rgba);
}

/** Builds a wsrv.nl URL that outputs a square PNG of `size`×`size` without distortion. */
export function buildWsrvIconUrl(sourceUrl: string, size: number, options: { opaque: boolean }): string {
  let raw = sourceUrl;
  if (raw.includes("wsrv.nl")) {
    try {
      raw = new URL(raw).searchParams.get("url") ?? raw;
    } catch {
      // keep raw
    }
  }
  const params = new URLSearchParams({ url: raw, w: String(size), h: String(size), fit: "contain", output: "png" });
  if (options.opaque) {
    params.set("bg", "ffffff");
    params.set("cbg", "ffffff");
  }
  return `https://wsrv.nl/?${params.toString()}`;
}

function isPngBuffer(buf: Buffer): boolean {
  return buf.length >= PNG_SIGNATURE.length && buf.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);
}

/** Fetches a store's logo/favicon as a square PNG via wsrv.nl, falling back to a direct square PNG or generated initial PNG. */
export async function resolveStoreIconPng(
  input: {
    name: string;
    iconUrl: string | null | undefined;
    themeColor: string;
    size: number;
    maskable: boolean;
    opaque: boolean;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<Buffer> {
  const iconUrl = input.iconUrl?.trim();
  if (iconUrl && iconUrl.startsWith("https://")) {
    const wsrvUrl = buildWsrvIconUrl(iconUrl, input.size, { opaque: input.opaque || input.maskable });
    try {
      const res = await fetchImpl(wsrvUrl, {
        headers: { Accept: "image/png" },
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (isPngBuffer(buf)) return buf;
      }
    } catch {
      // fall through to direct fetch or generated fallback
    }
    try {
      const directRes = await fetchImpl(iconUrl, {
        headers: { Accept: "image/png" },
        signal: AbortSignal.timeout(3000),
      });
      if (directRes.ok) {
        const buf = Buffer.from(await directRes.arrayBuffer());
        const detected = detectMimeType(buf);
        const dims = detected?.mime === "image/png" ? getImageDimensions(buf, "image/png") : null;
        if (dims && dims.width === dims.height) return buf;
      }
    } catch {
      // fall through to generated fallback
    }
  }
  return buildFallbackIconPng(input);
}
