/** Helpers for launch-smoke.mjs: step runner, HTTP call, OTP entry, browser checks. */
import readline from "node:readline/promises";

export function createKit({ API, OTP_CODE, PROMPT }) {
  const results = [];
  async function step(name, fn) {
    const t0 = Date.now();
    try {
      const note = await fn();
      results.push({ name, ok: true });
      console.log(`PASS  ${name}${note ? ` (${note})` : ""} [${Date.now() - t0} ms]`);
      return true;
    } catch (e) {
      results.push({ name, ok: false });
      console.log(`FAIL  ${name}: ${e instanceof Error ? e.message : e}`);
      return false;
    }
  }
  function must(cond, msg) { if (!cond) throw new Error(msg); }

  let storeIdHeader = null;
  /** Local (non-production) APIs pick the store from x-store-id, not from the host. */
  const setStoreId = (id) => { storeIdHeader = id; };

  async function call(method, path, { host, token, json, form } = {}) {
    const headers = {};
    if (host) headers["x-store-host"] = host;
    if (storeIdHeader) headers["x-store-id"] = storeIdHeader;
    if (token) headers.authorization = `Bearer ${token}`;
    if (json !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(`${API}/api${path}`, {
      method, headers, body: form ?? (json !== undefined ? JSON.stringify(json) : undefined),
    });
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = text; }
    return { status: res.status, body };
  }

  async function otpCode(label) {
    if (!PROMPT) return OTP_CODE;
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const code = (await rl.question(`WhatsApp code for ${label}: `)).trim();
    rl.close();
    return code;
  }

  /** Sign in on the store's host with WhatsApp OTP; returns the access token. */
  async function login(host, storeId, phone, label) {
    const hostHeaders = { host };
    const req = await call("POST", "/auth/otp/request", { ...hostHeaders, json: { phone } });
    must(req.status === 200, `otp request ${req.status} ${JSON.stringify(req.body)}`);
    const code = await otpCode(label);
    const ver = await call("POST", "/auth/otp/verify", { ...hostHeaders, json: { phone, code } });
    must(ver.status === 200 && ver.body?.access_token, `otp verify ${ver.status} ${JSON.stringify(ver.body)}`);
    return ver.body.access_token;
  }


  async function browserCheck(fn) {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch();
    try { return await fn(await browser.newPage()); } finally { await browser.close(); }
  }

  return { results, step, must, call, otpCode, login, browserCheck, setStoreId };
}
