import { isProductionRuntime } from "./lib/runtime-env";
import express, { type Express } from "express";
import cors from "cors";
import helmet from "helmet";
import pinoHttp from "pino-http";
import { randomUUID } from "node:crypto";
import router from "./routes";
import { logger } from "./lib/logger";
import { isAllowedOrigin } from "./lib/origin";
import { storeContext } from "./middlewares/storeContext";
import { isVerifiedStoreOrigin } from "./lib/store-origins";
import { errorHandler } from "./middlewares/errorHandler";
import { nameRequestSpan } from "./lib/observability";
import { sentryTunnelHandler } from "./routes/sentry-tunnel";
import { evolutionWebhookHandler, requireEvolutionWebhookHeader } from "./routes/webhooks/evolution";
import { CorsOriginError, corsRejection } from "./middlewares/corsRejection";
import { jsonBodyLimit } from "./middlewares/jsonBodyLimit";
import { config } from "./lib/config";
import {
  TILL_LOOKUP_PATH,
  apiRateLimits,
  evolutionWebhookRateLimit,
  sentryTunnelRateLimit,
  tillLookupRateLimit,
} from "./middlewares/rateLimits";

const app: Express = express();

// SEC-004: Trust proxy for correct client IP behind Railway
app.set("trust proxy", 1);

// SEC-009: Security headers (before CORS)
app.use(helmet());

// SEC-003: Explicit CORS origin whitelist
const allowedOrigins = config.allowedOrigins;
app.use(
  cors({
    origin:
      isProductionRuntime()
        ? (origin, callback) => {
            if (isAllowedOrigin(origin, allowedOrigins, config.platformDomain)) {
              callback(null, true);
              return;
            }
            // Custom domains: a verified store_domains hostname is an allowed origin.
            isVerifiedStoreOrigin(origin as string).then(
              (ok) => (ok ? callback(null, true) : callback(new CorsOriginError())),
              () => callback(new CorsOriginError()),
            );
          }
        : true,
    credentials: true,
    // #702: the storefront reads Retry-After on a 429 to wait before one retry.
    exposedHeaders: ["Retry-After"],
    maxAge: 86_400,
  }),
);
// A refused origin gets a clean 403, not the central handler's 500 (#384).
app.use(corsRejection);

app.use(TILL_LOOKUP_PATH, tillLookupRateLimit);
app.use(apiRateLimits);

app.use(
  pinoHttp({
    logger,
    // Request id: reuse a sane inbound X-Request-Id (proxy/client), else generate; echoed back so a user report can be traced.
    genReqId(req, res) {
      const inbound = req.headers["x-request-id"];
      const id = typeof inbound === "string" && /^[\w-]{8,64}$/.test(inbound) ? inbound : randomUUID();
      res.setHeader("X-Request-Id", id);
      return id;
    },
    // Evaluated at log time, so store_id / route are known (set by storeContext and the router).
    customProps(req) {
      const r = req as typeof req & { store?: { id: string }; storeId?: string; route?: { path?: string }; baseUrl?: string };
      return {
        store_id: r.store?.id ?? r.storeId,
        route: r.route?.path ? `${req.method} ${r.baseUrl ?? ""}${r.route.path}` : undefined,
      };
    },
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

app.use(nameRequestSpan);

// Proxy browser Sentry envelopes before JSON parsing and storeContext so ad-blockers cannot drop them.
// 2mb accommodates error-triggered Session Replay segment envelopes without opening a large DoS surface.
app.post("/api/sentry-tunnel", sentryTunnelRateLimit, express.raw({ type: "*/*", limit: "2mb" }), sentryTunnelHandler);

// Inbound Evolution API v2 webhooks arrive from the private service without a store Host header.
// Rate-limited, header-gated before body parsing, and capped at 16 KB to resist unauthenticated floods.
app.post(
  "/api/webhooks/evolution",
  evolutionWebhookRateLimit,
  requireEvolutionWebhookHeader,
  express.json({ limit: "16kb" }),
  evolutionWebhookHandler,
);

// SEC-012 / CNT-021: Explicit JSON body size limit
app.use(jsonBodyLimit);
app.use(express.urlencoded({ extended: true, limit: "100kb" }));

app.use("/api", storeContext, router);

// Central error handler — registered AFTER routes (R4.1); exactly one, last.
app.use(errorHandler);

export default app;
