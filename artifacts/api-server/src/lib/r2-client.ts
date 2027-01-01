import { AwsClient } from "aws4fetch";

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicUrl: string;
}

export const R2_ENV_KEYS = [
  "R2_ACCOUNT_ID",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "R2_BUCKET",
  "R2_PUBLIC_URL",
] as const;

export function resolveR2Config(env: Record<string, string | undefined>): R2Config | null {
  const values = {
    accountId: (env.R2_ACCOUNT_ID ?? "").trim(),
    accessKeyId: (env.R2_ACCESS_KEY_ID ?? "").trim(),
    secretAccessKey: (env.R2_SECRET_ACCESS_KEY ?? "").trim(),
    bucket: (env.R2_BUCKET ?? "").trim(),
    publicUrl: (env.R2_PUBLIC_URL ?? "").trim().replace(/\/+$/, ""),
  };
  const setCount = Object.values(values).filter(Boolean).length;
  if (setCount === 0) return null;
  if (setCount < R2_ENV_KEYS.length) {
    const missing = R2_ENV_KEYS.filter((k) => !(env[k] ?? "").trim());
    throw new Error(`Incomplete R2 configuration; missing: ${missing.join(", ")}`);
  }
  return values;
}

function encodeKey(key: string): string {
  return key.split("/").map((seg) => encodeURIComponent(seg)).join("/");
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractXmlTag(xml: string, tag: string): string | null {
  const match = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
  return match ? decodeXmlEntities(match[1]) : null;
}

function extractXmlKeys(xml: string): string[] {
  const keys: string[] = [];
  const re = /<Key>([\s\S]*?)<\/Key>/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) {
    keys.push(decodeXmlEntities(match[1]));
  }
  return keys;
}

export interface R2Client {
  readonly publicUrl: string;
  putObject(key: string, body: Buffer | Uint8Array, contentType: string): Promise<string>;
  headObject(key: string): Promise<boolean>;
  deleteObject(key: string): Promise<void>;
  listKeysByPrefix(prefix: string): Promise<string[]>;
  deleteByPrefix(prefix: string): Promise<number>;
}

const DELETE_CONCURRENCY = 10;
const DEFAULT_TIMEOUT_MS = 30_000;

export function createR2Client(
  config: R2Config,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): R2Client {
  const aws = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: "s3",
    region: "auto",
  });
  const bucketEndpoint = `https://${config.accountId}.r2.cloudflarestorage.com/${encodeURIComponent(config.bucket)}`;
  const publicUrl = config.publicUrl.replace(/\/+$/, "");

  async function signedFetch(url: string, init: RequestInit): Promise<Response> {
    const req = await aws.sign(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    return fetchImpl(req, { signal: req.signal });
  }

  return {
    publicUrl,

    async putObject(key, body, contentType) {
      const res = await signedFetch(`${bucketEndpoint}/${encodeKey(key)}`, {
        method: "PUT",
        headers: {
          "Content-Type": contentType,
          "Cache-Control": "public, max-age=31536000, immutable",
        },
        body: new Uint8Array(body),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`R2 PutObject failed (${res.status}): ${text || res.statusText}`);
      }
      return `${publicUrl}/${key}`;
    },

    async headObject(key) {
      const res = await signedFetch(`${bucketEndpoint}/${encodeKey(key)}`, { method: "HEAD" });
      if (res.status === 404) return false;
      if (!res.ok) {
        throw new Error(`R2 HeadObject failed (${res.status}): ${res.statusText}`);
      }
      return true;
    },

    async deleteObject(key) {
      const res = await signedFetch(`${bucketEndpoint}/${encodeKey(key)}`, { method: "DELETE" });
      if (res.status === 404) return;
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`R2 DeleteObject failed (${res.status}): ${text || res.statusText}`);
      }
    },

    async listKeysByPrefix(prefix) {
      const keys: string[] = [];
      let token: string | null = null;
      for (;;) {
        const params = new URLSearchParams({ "list-type": "2", prefix });
        if (token) params.set("continuation-token", token);
        const res = await signedFetch(`${bucketEndpoint}?${params.toString()}`, { method: "GET" });
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          throw new Error(`R2 ListObjectsV2 failed (${res.status}): ${text || res.statusText}`);
        }
        const xml = await res.text();
        keys.push(...extractXmlKeys(xml));
        const truncated = extractXmlTag(xml, "IsTruncated") === "true";
        const nextToken = extractXmlTag(xml, "NextContinuationToken");
        if (!truncated || !nextToken) break;
        token = nextToken;
      }
      return keys;
    },

    async deleteByPrefix(prefix) {
      if (!prefix || !prefix.endsWith("/")) {
        throw new Error("R2 deleteByPrefix requires a non-empty prefix ending with '/'");
      }
      const keys = await this.listKeysByPrefix(prefix);
      for (let i = 0; i < keys.length; i += DELETE_CONCURRENCY) {
        await Promise.all(keys.slice(i, i + DELETE_CONCURRENCY).map((k) => this.deleteObject(k)));
      }
      return keys.length;
    },
  };
}
