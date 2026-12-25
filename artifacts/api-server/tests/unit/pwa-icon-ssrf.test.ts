import { describe, expect, it, vi } from "vitest";
import { getImageDimensions } from "../../src/lib/asset-uploader";
import { MAX_ICON_FETCH_BYTES, readResponseBytesWithLimit, validateOwnedStoreAssetUrl } from "../../src/lib/pwa-icon-fetch";
import { buildFallbackIconPng, buildWsrvIconUrl, resolveStoreIconPng } from "../../src/lib/pwa-icon-png";
import { DEFAULT_STORE_ID } from "../helpers/store.js";

const STORE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const STORE_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SUPABASE_URL = "https://proj.supabase.co";
const R2_URL = "https://media.example.test";
const storageOrigins = { supabaseUrl: SUPABASE_URL, r2PublicUrl: R2_URL };

function baseInput(iconUrl: string | null, storeId = STORE_A) {
  return {
    storeId,
    name: "Shop",
    iconUrl,
    themeColor: "#0F766E",
    size: 192,
    maskable: false,
    opaque: false,
    storageOrigins,
  };
}

describe("PWA icon proxy SSRF, redirect, and memory cap (#738, #736)", () => {
  const rejectedUrls: Array<[string, string]> = [
    ["arbitrary external URL", "https://evil.example/logo.png"],
    ["cloud metadata IP", "http://169.254.169.254/latest/meta-data/"],
    ["https metadata IP", "https://169.254.169.254/storage/v1/object/public/site-assets/a/1.png"],
    ["loopback IP", "https://127.0.0.1/storage/v1/object/public/site-assets/a/1.png"],
    ["localhost", "https://localhost/storage/v1/object/public/site-assets/a/1.png"],
    ["origin-spoofed Supabase path", `https://evil.example/storage/v1/object/public/site-assets/${STORE_A}/logo.png`],
    ["query-spoofed Supabase path", `https://evil.example/?x=/storage/v1/object/public/site-assets/${STORE_A}/logo.png`],
    ["cross-store Supabase URL", `${SUPABASE_URL}/storage/v1/object/public/site-assets/${STORE_B}/logo.png`],
    ["cross-store R2 URL", `${R2_URL}/${STORE_B}/logos/logo.png`],
    ["wsrv.nl wrapped internal URL", "https://wsrv.nl/?url=http://169.254.169.254/latest/meta-data"],
    ["URL with embedded credentials", `https://user:pass@proj.supabase.co/storage/v1/object/public/site-assets/${STORE_A}/logo.png`],
    ["non-https scheme", `http://proj.supabase.co/storage/v1/object/public/site-assets/${STORE_A}/logo.png`],
    ["path traversal", `${SUPABASE_URL}/storage/v1/object/public/site-assets/${STORE_A}/../${STORE_B}/logo.png`],
    ["wsrv.nl filename with query-string SSRF", `${SUPABASE_URL}/storage/v1/object/public/site-assets/${STORE_A}/wsrv.nl.png?url=http://169.254.169.254/latest/meta-data/`],
    ["hash fragment on owned URL", `${SUPABASE_URL}/storage/v1/object/public/site-assets/${STORE_A}/logo.png#frag`],
  ];

  it.each(rejectedUrls)("rejects %s without calling fetchImpl", async (_label, iconUrl) => {
    const fetchMock = vi.fn<typeof fetch>();
    const out = await resolveStoreIconPng(baseInput(iconUrl), fetchMock);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getImageDimensions(out, "image/png")).toEqual({ width: 192, height: 192 });
  });

  it("does not unwrap query-less owned paths whose filename contains wsrv.nl", async () => {
    const ownedWsrvName = `${SUPABASE_URL}/storage/v1/object/public/site-assets/${STORE_A}/wsrv.nl.png`;
    const built = buildWsrvIconUrl(ownedWsrvName, 192, { opaque: false });
    expect(new URL(built).searchParams.get("url")).toBe(ownedWsrvName);
    const samplePng = buildFallbackIconPng({ name: "W", themeColor: "#0F766E", size: 192, maskable: false });
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(samplePng, { status: 200 }));
    const out = await resolveStoreIconPng(baseInput(ownedWsrvName), fetchMock);
    expect(out.equals(samplePng)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(built);
  });

  it("still rejects http://127.0.0.1:54321 in validateOwnedStoreAssetUrl even when supabaseUrl is local dev", () => {
    const localUrl = `http://127.0.0.1:54321/storage/v1/object/public/site-assets/${STORE_A}/logo.png`;
    expect(validateOwnedStoreAssetUrl(localUrl, STORE_A, { supabaseUrl: "http://127.0.0.1:54321" })).toBeNull();
  });

  it("allows legacy unprefixed Supabase path for FIRST_STORE_ID only", async () => {
    const legacyUrl = `${SUPABASE_URL}/storage/v1/object/public/site-assets/logos/legacy.png`;
    const blockedFetch = vi.fn<typeof fetch>();
    await resolveStoreIconPng(baseInput(legacyUrl, STORE_A), blockedFetch);
    expect(blockedFetch).not.toHaveBeenCalled();

    const samplePng = buildFallbackIconPng({ name: "F", themeColor: "#0F766E", size: 192, maskable: false });
    const okFetch = vi.fn<typeof fetch>(async () => new Response(samplePng, { status: 200 }));
    const out = await resolveStoreIconPng(baseInput(legacyUrl, DEFAULT_STORE_ID), okFetch);
    expect(okFetch).toHaveBeenCalledTimes(1);
    expect(out.equals(samplePng)).toBe(true);
  });

  it.each([
    ["Supabase site-assets", `${SUPABASE_URL}/storage/v1/object/public/site-assets/${STORE_A}/logos/1.png`],
    ["Supabase product-images", `${SUPABASE_URL}/storage/v1/object/public/product-images/${STORE_A}/1.png`],
    ["R2 public CDN", `${R2_URL}/${STORE_A}/logos/1.webp`],
  ])("allows owned %s URL and passes redirect: 'error'", async (_label, iconUrl) => {
    const samplePng = buildFallbackIconPng({ name: "S", themeColor: "#0F766E", size: 192, maskable: false });
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(samplePng, { status: 200 }));
    const out = await resolveStoreIconPng(baseInput(iconUrl), fetchMock);
    expect(out.equals(samplePng)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1]).toEqual(expect.objectContaining({ redirect: "error" }));
  });

  it("passes redirect: 'error' on direct fallback fetch and returns fallback PNG when redirects reject", async () => {
    const ownedUrl = `${R2_URL}/${STORE_A}/logos/1.png`;
    const redirectErr = vi.fn<typeof fetch>(async () => {
      throw new TypeError("redirect mode is set to error");
    });
    const out = await resolveStoreIconPng(baseInput(ownedUrl), redirectErr);
    expect(redirectErr).toHaveBeenCalledTimes(2);
    expect(redirectErr.mock.calls[0]?.[1]).toEqual(expect.objectContaining({ redirect: "error" }));
    expect(redirectErr.mock.calls[1]?.[1]).toEqual(expect.objectContaining({ redirect: "error" }));
    expect(getImageDimensions(out, "image/png")).toEqual({ width: 192, height: 192 });
  });

  it("cancels and falls back when Content-Length exceeds 2 MB without draining stream", async () => {
    const ownedUrl = `${R2_URL}/${STORE_A}/logos/1.png`;
    let chunksPulled = 0;
    let cancelCalls = 0;
    const makeOversizedHeaderRes = () =>
      new Response(
        new ReadableStream<Uint8Array>(
          {
            pull(controller) {
              chunksPulled += 1;
              controller.enqueue(new Uint8Array(1024));
            },
            cancel() {
              cancelCalls += 1;
            },
          },
          { highWaterMark: 0 },
        ),
        { status: 200, headers: { "Content-Length": String(MAX_ICON_FETCH_BYTES + 1) } },
      );
    const fetchMock = vi.fn<typeof fetch>(async () => makeOversizedHeaderRes());
    const out = await resolveStoreIconPng(baseInput(ownedUrl), fetchMock);
    expect(chunksPulled).toBe(0);
    expect(cancelCalls).toBe(2);
    expect(getImageDimensions(out, "image/png")).toEqual({ width: 192, height: 192 });
  });

  it("cancels chunked ReadableStream early when streamed bytes exceed 2 MB", async () => {
    const ownedUrl = `${R2_URL}/${STORE_A}/logos/1.png`;
    const chunkSize = 512 * 1024;
    let pullsTotal = 0;
    let cancelCalls = 0;
    const makeChunkedRes = () => {
      let emitted = 0;
      return new Response(
        new ReadableStream<Uint8Array>(
          {
            pull(controller) {
              pullsTotal += 1;
              emitted += 1;
              if (emitted > 20) {
                controller.close();
                return;
              }
              controller.enqueue(new Uint8Array(chunkSize));
            },
            cancel() {
              cancelCalls += 1;
            },
          },
          { highWaterMark: 0 },
        ),
        { status: 200 },
      );
    };
    const fetchMock = vi.fn<typeof fetch>(async () => makeChunkedRes());
    const out = await resolveStoreIconPng(baseInput(ownedUrl), fetchMock);
    expect(cancelCalls).toBe(2);
    // Two fetches * 5 pulls each (5 * 512 KB = 2.5 MB > 2 MB) -> stopped well before 20 chunks per call.
    expect(pullsTotal).toBe(10);
    expect(getImageDimensions(out, "image/png")).toEqual({ width: 192, height: 192 });
  });

  it("enforces 2 MB cap when mock Response.body is null", async () => {
    const okMock = {
      headers: new Headers(),
      body: null,
      arrayBuffer: async () => new Uint8Array(16).buffer,
    } as unknown as Response;
    const oversizedMock = {
      headers: new Headers(),
      body: null,
      arrayBuffer: async () => new Uint8Array(MAX_ICON_FETCH_BYTES + 1).buffer,
    } as unknown as Response;
    expect((await readResponseBytesWithLimit(okMock))?.byteLength).toBe(16);
    expect(await readResponseBytesWithLimit(oversizedMock)).toBeNull();
  });
});
