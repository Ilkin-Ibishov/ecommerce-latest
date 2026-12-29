/**
 * Proof of concept (docs/design-notes/api-on-workers.md): the same Express app served by a Cloudflare Worker
 * through `cloudflare:node` instead of `node:http` on Railway. Config: `wrangler.api.jsonc`.
 * Not deployed; `wrangler dev -c wrangler.api.jsonc` only.
 */
import { handleAsNodeRequest } from "cloudflare:node";

const PORT = 3000;

// The app is loaded on the first request, not at module load: express-rate-limit's MemoryStore starts a
// setInterval when a limiter is created, and Workers forbid timers in global scope.
let ready: Promise<void> | null = null;
function start(): Promise<void> {
  ready ??= (async () => {
    const [{ default: app }, { assertStartupConfig }] = await Promise.all([
      import("./app"),
      import("./lib/startup-checks"),
    ]);
    assertStartupConfig();
    app.listen(PORT);
  })();
  return ready;
}

async function handle(request: Request): Promise<Response> {
  await start();
  // Express takes the client IP from X-Forwarded-For (`trust proxy` 1). Cloudflare puts the real address in
  // CF-Connecting-IP; overwrite so a client cannot pick its own rate-limit bucket.
  const ip = request.headers.get("cf-connecting-ip");
  if (ip) {
    const headers = new Headers(request.headers);
    headers.set("x-forwarded-for", ip);
    request = new Request(request, { headers });
  }
  return handleAsNodeRequest(PORT, request);
}

// The Worker's incoming-request handler (not an outbound fetch).
export default { fetch: handle };
