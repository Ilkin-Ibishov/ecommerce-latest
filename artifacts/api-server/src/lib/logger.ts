import pino from "pino";
import { config } from "./config";

const isProduction = config.isProduction;

export const logger = pino({
  level: config.logLevel ?? "info",
  redact: [
    "req.headers.authorization",
    "req.headers.cookie",
    "res.headers['set-cookie']",
    "phone",
    "*.phone",
    "customer_phone",
    "*.customer_phone",
    "code",
    "*.code",
  ],
  ...(isProduction
    ? {}
    : {
        transport: {
          target: "pino-pretty",
          options: { colorize: true },
        },
      }),
});
