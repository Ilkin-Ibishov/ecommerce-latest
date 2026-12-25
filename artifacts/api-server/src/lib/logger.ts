import pino from "pino";
import { config } from "./config";

const isProduction = config.isProduction;

export const logger = pino({
  level: config.logLevel ?? "info",
  redact: [
    "req.headers.authorization",
    "req.headers.cookie",
    "req.headers['x-webhook-secret']",
    "req.headers.apikey",
    "res.headers['set-cookie']",
    "phone",
    "*.phone",
    "customer_phone",
    "*.customer_phone",
    "sender_phone",
    "*.sender_phone",
    "apikey",
    "*.apikey",
    "token",
    "*.token",
    "qr_base64",
    "*.qr_base64",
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
