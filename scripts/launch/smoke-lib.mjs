// Helpers for scripts/launch/smoke.mjs: HTTP calls against the API and where the one-time codes come from.
// Nothing here prints a code, a token or a cookie; error text is cut down to the API's own error fields.
import fs from "node:fs";
import readline from "node:readline";
import { randomInt, randomUUID } from "node:crypto";

export const apiUrl = (process.env.API_URL ?? "").replace(/\/+$/, "");

/** Thrown by a step; the message is printed after "FAIL <step>: ". */
export class StepError extends Error {}

const JWT_LIKE = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;

/** A short, safe description of a response: status plus the API's error/reason fields, never the raw body. */
export function why(res) {
  const b = res.body && typeof res.body === "object" ? res.body : {};
  const parts = [`HTTP ${res.status}`];
  for (const k of ["error", "reason", "message"]) {
    if (typeof b[k] === "string") parts.push(`${k}=${b[k].slice(0, 160)}`);
  }
  return parts.join(" ").replace(JWT_LIKE, "<redacted>");
}

/**
 * One API call. `host` goes in X-Store-Host, the header storeContext reads first to pick the store
 * (artifacts/api-server/src/middlewares/storeContext.ts). `token` is a Supabase access token (Bearer).
 */
export async function call(method, path, { host, token, body, headers = {} } = {}) {
  const h = { Accept: "application/json", ...headers };
  if (host) h["X-Store-Host"] = host;
  if (token) h.Authorization = `Bearer ${token}`;
  if (body !== undefined) h["Content-Type"] = "application/json";
  let res;
  try {
    res = await fetch(`${apiUrl}/api${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (e) {
    throw new StepError(`${method} /api${path} could not connect (${e.cause?.code ?? e.message})`);
  }
  const text = await res.text();
  let parsed = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    /* CSV or plain text: keep the text */
  }
  return { status: res.status, body: parsed, text };
}

export function expectStatus(res, wanted, what) {
  const ok = Array.isArray(wanted) ? wanted.includes(res.status) : res.status === wanted;
  if (!ok) throw new StepError(`${what}: expected ${wanted}, got ${why(res)}`);
  return res.body;
}

/** A random Azerbaijan mobile number (+994 77 …). Local runs only; production runs pass real phones. */
export function randomPhone() {
  return `+99477${String(randomInt(0, 10_000_000)).padStart(7, "0")}`;
}

export const newKey = () => randomUUID();

// ─── One-time codes ──────────────────────────────────────────────────────────────────────────────
// SMOKE_OTP=log    (local) read the code from the API server's own log file SMOKE_API_LOG. Outside production the
//                  API keeps codes in memory and logs "[DEV OTP] Store: <id> Phone: <phone> → Code: <code>"
//                  (artifacts/api-server/src/lib/otp.ts, requestOTP). Nothing is sent over WhatsApp.
// SMOKE_OTP=prompt (production) ask on the terminal for the code that WhatsApp delivered to the phone.

const otpMode = process.env.SMOKE_OTP ?? "";
const logPath = process.env.SMOKE_API_LOG ?? "";

export function checkOtpConfig() {
  if (otpMode === "log") {
    if (!logPath || !fs.existsSync(logPath)) throw new StepError("SMOKE_OTP=log needs SMOKE_API_LOG, the API server's log file");
  } else if (otpMode === "prompt") {
    if (!process.stdin.isTTY) throw new StepError("SMOKE_OTP=prompt needs a terminal to type the codes into");
  } else {
    throw new StepError("set SMOKE_OTP to log (local, with SMOKE_API_LOG) or prompt (codes typed from WhatsApp)");
  }
}

/** Call before asking the API for a code: remembers where the log ends, so an older code is never reused. */
export function otpMark() {
  return otpMode === "log" ? fs.statSync(logPath).size : 0;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The code the API issued for `phone` since `mark`. */
export async function otpCode(phone, mark, purpose) {
  if (otpMode === "prompt") return askCode(phone, purpose);
  const digits = phone.replace(/\D/g, "");
  for (let i = 0; i < 20; i++) {
    const fd = fs.openSync(logPath, "r");
    const size = fs.fstatSync(fd).size;
    const buf = Buffer.alloc(Math.max(0, size - mark));
    fs.readSync(fd, buf, 0, buf.length, mark);
    fs.closeSync(fd);
    let code = null;
    for (const line of buf.toString("utf8").split("\n")) {
      const m = /\[DEV OTP\].*Phone: \+?(\d+)\D+Code: (\d{6})/.exec(line);
      if (m && m[1] === digits) code = m[2];
    }
    if (code) return code;
    await sleep(250);
  }
  throw new StepError(`no code for ${phone} appeared in SMOKE_API_LOG (is the API running outside production?)`);
}

function askCode(phone, purpose) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  return new Promise((resolve) => {
    rl.question(`Code sent by WhatsApp to ${phone} (${purpose}): `, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}
