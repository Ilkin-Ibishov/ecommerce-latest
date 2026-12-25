const POSTHOG_INGEST_PREFIX = "/ingest";
const POSTHOG_EU_API_ORIGIN = "https://eu.i.posthog.com";
const POSTHOG_EU_ASSETS_ORIGIN = "https://eu-assets.i.posthog.com";
const ALLOWED_METHODS = new Set(["GET", "HEAD", "POST", "OPTIONS"]);
const STRIPPED_REQ_HEADERS = [
  "cookie",
  "authorization",
  "host",
  "cf-connecting-ip",
  "true-client-ip",
  "x-forwarded-for",
  "x-real-ip",
];

export function isPostHogIngestPath(pathname: string): boolean {
  return pathname === POSTHOG_INGEST_PREFIX || pathname.startsWith(`${POSTHOG_INGEST_PREFIX}/`);
}

export async function proxyPostHogIngest(
  request: Request,
  url: URL,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const method = request.method.toUpperCase();
  if (!ALLOWED_METHODS.has(method)) {
    return new Response("Method Not Allowed", { status: 405 });
  }
  if (method === "OPTIONS") {
    return new Response(null, { status: 204 });
  }

  const subPath = url.pathname.slice(POSTHOG_INGEST_PREFIX.length) || "/";
  const isAssetPath = subPath.startsWith("/static/") || subPath.startsWith("/array/");
  const targetOrigin = isAssetPath ? POSTHOG_EU_ASSETS_ORIGIN : POSTHOG_EU_API_ORIGIN;
  const upstreamUrl = `${targetOrigin}${subPath}${url.search}`;

  const headers = new Headers(request.headers);
  for (const name of STRIPPED_REQ_HEADERS) {
    headers.delete(name);
  }

  try {
    const body = method === "GET" || method === "HEAD" ? undefined : await request.arrayBuffer();
    const upstreamRes = await fetchImpl(upstreamUrl, {
      method,
      headers,
      ...(body !== undefined ? { body } : {}),
      redirect: "follow",
    });
    const resHeaders = new Headers(upstreamRes.headers);
    resHeaders.delete("set-cookie");
    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers: resHeaders,
    });
  } catch {
    return new Response("PostHog upstream unreachable", {
      status: 502,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}
