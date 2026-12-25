import { describe, it, expect, vi } from "vitest";
import { createR2Client, resolveR2Config, type R2Config } from "../../src/lib/r2-client";

const CONFIG: R2Config = {
  accountId: "acc123",
  accessKeyId: "key123",
  secretAccessKey: "secret123",
  bucket: "satio-media-test",
  publicUrl: "https://media-test.satio.website/",
};

describe("resolveR2Config", () => {
  it("returns null when no R2 variables are set", () => {
    expect(resolveR2Config({})).toBeNull();
  });

  it("throws when R2 configuration is partial", () => {
    expect(() => resolveR2Config({ R2_ACCOUNT_ID: "acc123", R2_BUCKET: "b" })).toThrow(/Incomplete R2/);
  });

  it("returns normalized config with trailing slash stripped", () => {
    const cfg = resolveR2Config({
      R2_ACCOUNT_ID: "acc123",
      R2_ACCESS_KEY_ID: "k",
      R2_SECRET_ACCESS_KEY: "s",
      R2_BUCKET: "b",
      R2_PUBLIC_URL: "https://media.satio.website///",
    });
    expect(cfg).toEqual({
      accountId: "acc123",
      accessKeyId: "k",
      secretAccessKey: "s",
      bucket: "b",
      publicUrl: "https://media.satio.website",
    });
  });
});

describe("createR2Client", () => {
  it("uploads with immutable Cache-Control and returns the public URL", async () => {
    const calls: Array<{ url: string; method: string; contentType: string | null; cacheControl: string | null }> = [];
    const mockFetch: typeof fetch = vi.fn(async (input) => {
      const req = input as Request;
      calls.push({
        url: req.url,
        method: req.method,
        contentType: req.headers.get("Content-Type"),
        cacheControl: req.headers.get("Cache-Control"),
      });
      return new Response(null, { status: 200 });
    });

    const r2 = createR2Client(CONFIG, mockFetch);
    const url = await r2.putObject("store-1/products/img.webp", Buffer.from("webp"), "image/webp");

    expect(url).toBe("https://media-test.satio.website/store-1/products/img.webp");
    expect(calls).toEqual([
      {
        url: "https://acc123.r2.cloudflarestorage.com/satio-media-test/store-1/products/img.webp",
        method: "PUT",
        contentType: "image/webp",
        cacheControl: "public, max-age=31536000, immutable",
      },
    ]);
  });

  it("handles headObject 200 and 404", async () => {
    const mockFetch: typeof fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }));

    const r2 = createR2Client(CONFIG, mockFetch);
    expect(await r2.headObject("a/b.png")).toBe(true);
    expect(await r2.headObject("a/missing.png")).toBe(false);
  });

  it("treats 404 on deleteObject as a no-op and throws on 500", async () => {
    const mockFetch: typeof fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response("boom", { status: 500 }));

    const r2 = createR2Client(CONFIG, mockFetch);
    await expect(r2.deleteObject("a/gone.png")).resolves.toBeUndefined();
    await expect(r2.deleteObject("a/err.png")).rejects.toThrow(/R2 DeleteObject failed \(500\)/);
  });

  it("paginates ListObjectsV2 and deletes all matching keys in deleteByPrefix", async () => {
    const deleted: string[] = [];
    const mockFetch: typeof fetch = vi.fn(async (input) => {
      const req = input as Request;
      const u = new URL(req.url);
      if (req.method === "GET") {
        const token = u.searchParams.get("continuation-token");
        if (!token) {
          return new Response(
            `<ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>tok2</NextContinuationToken><Contents><Key>s1/a&amp;1.png</Key></Contents></ListBucketResult>`,
            { status: 200 },
          );
        }
        return new Response(
          `<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>s1/sub/b.png</Key></Contents></ListBucketResult>`,
          { status: 200 },
        );
      }
      if (req.method === "DELETE") {
        deleted.push(u.pathname);
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 400 });
    });

    const r2 = createR2Client(CONFIG, mockFetch);
    const count = await r2.deleteByPrefix("s1/");
    expect(count).toBe(2);
    // The deletes run side by side (DELETE_CONCURRENCY), so they can finish in either order.
    expect([...deleted].sort()).toEqual([
      "/satio-media-test/s1/a%261.png",
      "/satio-media-test/s1/sub/b.png",
    ]);
  });

  it("refuses deleteByPrefix without a trailing slash", async () => {
    const r2 = createR2Client(CONFIG, vi.fn() as unknown as typeof fetch);
    await expect(r2.deleteByPrefix("s1")).rejects.toThrow(/ending with '\/'/);
    await expect(r2.deleteByPrefix("")).rejects.toThrow(/ending with '\/'/);
  });
});
