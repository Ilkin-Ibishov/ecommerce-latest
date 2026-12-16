import { isProductionRuntime } from "./lib/runtime-env";
import express, { type Express } from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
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
import { CorsOriginError, corsRejection } from "./middlewares/corsRejection";
import { jsonBodyLimit } from "./middlewares/jsonBodyLimit";
import { config } from "./lib/config";

const app: Express = express();

// SEC-004: Trust proxy for correct client IP behind Vercel/Railway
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
    maxAge: 86_400,
  }),
);
// A refused origin gets a clean 403, not the central handler's 500 (#384).
app.use(corsRejection);

// SEC-004: Global rate limit (100 req/min per IP).
// CI only: E2E_DISABLE_GLOBAL_RATELIMIT=1 lifts it, because parallel Playwright workers all reach
// the API from 127.0.0.1 and a 429 surfaces as a wrong UI state (the till shows "Not found").
// NEVER set it in production — same rule as E2E_DISABLE_AUTH_RATELIMIT (middlewares/rateLimits.ts).
const globalRateLimitDisabled = config.e2eDisableGlobalRateLimit;
app.use(
  rateLimit({
    skip: () => globalRateLimitDisabled,
    windowMs: 60_000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many requests, please try again later" },
  }),
);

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
app.post("/api/sentry-tunnel", express.raw({ type: "*/*", limit: "512kb" }), sentryTunnelHandler);

// SEC-012 / CNT-021: Explicit JSON body size limit
app.use(jsonBodyLimit);
app.use(express.urlencoded({ extended: true }));

app.use("/api", storeContext, router);

// Central error handler — registered AFTER routes (R4.1); exactly one, last.
app.use(errorHandler);

export default app;
