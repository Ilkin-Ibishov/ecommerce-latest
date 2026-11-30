import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import net from "node:net";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";

const CMD_SEED = "pnpm run seed:test";
const CMD_BUILD = "pnpm --filter @workspace/api-server run build";
const CMD_TEST_5 = "pnpm exec vitest --run --project api-integration --project env-validation --maxWorkers=2 --minWorkers=1";
const CMD_TEST_6 = "pnpm --filter @workspace/api-server exec vitest --run --config vitest.config.serial.ts";
const FORBIDDEN_ENV_FILES = [".env", ".env.test", "scripts/.env", "artifacts/api-server/.env", "artifacts/api-server/.env.test"];

// The five allowed skips in run 5 are:
// - four in coupons.test.ts, whose setup fails (they skip in test.yml too)
// - the live control-plane check in sec005-007-p2
const RUN_5_MAX_SKIPPED = 5;
const RUN_6_MAX_SKIPPED = 0;

function sanitize(text, { anonKey, serviceRoleKey, sessionSecret }) {
  if (!text) return "";
  let s = String(text);
  if (anonKey) s = s.replaceAll(anonKey, "[REDACTED_ANON_KEY]");
  if (serviceRoleKey) s = s.replaceAll(serviceRoleKey, "[REDACTED_SERVICE_KEY]");
  if (sessionSecret) s = s.replaceAll(sessionSecret, "[REDACTED_SESSION_SECRET]");
  return s.replace(/eyJ[A-Za-z0-9_\-\.]+/g, "[REDACTED_JWT]").replace(/sb_(?:secret|publishable)_[A-Za-z0-9_\-]+/gi, "[REDACTED_KEY]");
}

function printFailure(cmdOutput, logFile, secrets) {
  if (cmdOutput) console.error(sanitize(cmdOutput.split("\n").slice(-150).join("\n"), secrets));
  if (logFile && fs.existsSync(logFile)) {
    try {
      const s = fs.readFileSync(logFile, "utf8").split("\n").slice(-40).join("\n");
      if (s.trim()) console.error("--- Server log (last 40 lines) ---\n" + sanitize(s, secrets));
    } catch {}
  }
}

function checkPortFree(host, port) {
  return new Promise((resolve, reject) => {
    const s = net.connect({ host, port }).setTimeout(1000);
    s.once("connect", () => { s.destroy(); reject(new Error(`Port ${port} on ${host} is in use. Run with --skip-api.`)); });
    s.once("error", () => { s.destroy(); resolve(); });
    s.once("timeout", () => { s.destroy(); resolve(); });
  });
}

async function stopServer(proc) {
  if (!proc || proc.exitCode !== null) return;
  return new Promise((resolve) => {
    proc.once("exit", () => resolve());
    proc.kill();
    setTimeout(() => { try { proc.kill("SIGKILL"); } catch {} resolve(); }, 5000);
  });
}

function buildChildEnv({ apiUrl, anonKey, serviceRoleKey, sessionSecret }) {
  const env = {};
  const filter = /^(VITE_|SUPABASE_|CONTROL_PLANE_|PLATFORM_|STORE_|ULTRAMSG_|DATABASE_URL|BOOTSTRAP_|ADMIN_PHONE|API_URL|E2E_|OTP_|AUTH_|MESSAGING_)/i;
  for (const [k, v] of Object.entries(process.env)) if (!filter.test(k) && k.toUpperCase() !== "FORCE_COLOR") env[k] = v;
  return {
    ...env, SUPABASE_URL: apiUrl, VITE_SUPABASE_URL: apiUrl, SUPABASE_ANON_KEY: anonKey, VITE_SUPABASE_ANON_KEY: anonKey,
    SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey, SESSION_SECRET: sessionSecret, NODE_ENV: "development", PORT: "5000",
    API_URL: "http://localhost:5000", NO_COLOR: "1", SEC001_FIXED: "1", P1_FIXED: "1", P2_FIXED: "1", OTP_VERIFY_FIXED: "1",
    E2E_DISABLE_AUTH_RATELIMIT: "1", E2E_DISABLE_GLOBAL_RATELIMIT: "1",
  };
}

function checkTestResults(output, maxSkipped) {
  const line = output.split("\n").find((l) => /^\s*Tests\s+.*passed/.test(l));
  if (!line) return { ok: false, error: "Missing Tests summary line" };
  const clean = line.trim();
  const [failed, passed, skipped] = ["failed", "passed", "skipped"].map((k) => parseInt(clean.match(new RegExp(`(\\d+)\\s+${k}`))?.[1] || "0", 10));
  if (failed > 0) return { ok: false, line: clean, error: `${failed} test(s) failed` };
  if (passed === 0) return { ok: false, line: clean, error: "No tests passed" };
  if (skipped > maxSkipped) return { ok: false, line: clean, error: `Skipped ${skipped} tests (max allowed: ${maxSkipped})` };
  return { ok: true, line: clean };
}

async function assertServerRunning(proc) {
  if (proc.exitCode !== null) throw new Error(`Server exited with code ${proc.exitCode}`);
  let lastErr = null;
  for (let i = 0; i < 5; i++) {
    if (proc.exitCode !== null) throw new Error(`Server exited with code ${proc.exitCode}`);
    try {
      const res = await fetch("http://localhost:5000/api/healthz");
      if (res.ok) return;
      lastErr = new Error(`Server health check HTTP ${res.status}`);
    } catch (e) { lastErr = e; }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw lastErr || new Error("Server health check failed");
}

export async function runApiTests({ apiUrl, anonKey, serviceRoleKey }) {
  const host = new URL(apiUrl).hostname;
  if (host !== "127.0.0.1" && host !== "localhost") throw new Error(`API_URL hostname ${host} is neither 127.0.0.1 nor localhost`);
  for (const f of FORBIDDEN_ENV_FILES) {
    if (fs.existsSync(f)) throw new Error(`Found ${f}. Remove it or run with --skip-api.`);
  }
  await checkPortFree("127.0.0.1", 5000);
  await checkPortFree("::1", 5000);

  const sessionSecret = crypto.randomBytes(32).toString("hex");
  const secrets = { anonKey, serviceRoleKey, sessionSecret };
  const env = buildChildEnv({ apiUrl, anonKey, serviceRoleKey, sessionSecret });

  console.log("API: running seed:test...");
  const seedRes = spawnSync(CMD_SEED, { shell: true, env, encoding: "utf8", maxBuffer: 30 * 1024 * 1024 });
  if (seedRes.status !== 0) {
    printFailure((seedRes.stdout || "") + (seedRes.stderr || ""), null, secrets);
    throw new Error(`seed:test failed with exit code ${seedRes.status}`);
  }
  const seedLine = (seedRes.stdout || "").split("\n").find((l) => l.includes("Seed complete"));
  if (seedLine) console.log(seedLine.trim());

  console.log("API: building api-server...");
  const buildRes = spawnSync(CMD_BUILD, { shell: true, env, encoding: "utf8", maxBuffer: 30 * 1024 * 1024 });
  if (buildRes.status !== 0) {
    printFailure((buildRes.stdout || "") + (buildRes.stderr || ""), null, secrets);
    throw new Error(`api-server build failed with exit code ${buildRes.status}`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "api-tests-"));
  const logPath = path.join(tmpDir, "server.log");
  const logFd = fs.openSync(logPath, "w");
  let serverProc = null;

  try {
    console.log("API: starting server...");
    serverProc = spawn(process.execPath, ["--enable-source-maps", "./dist/index.mjs"], {
      cwd: "artifacts/api-server", env, shell: false, stdio: ["ignore", logFd, logFd],
    });

    let healthy = false;
    for (let i = 0; i < 30; i++) {
      if (serverProc.exitCode !== null) {
        printFailure("", logPath, secrets);
        throw new Error(`Server process exited prematurely with code ${serverProc.exitCode}`);
      }
      try {
        const res = await fetch("http://localhost:5000/api/healthz");
        if (res.ok) { healthy = true; break; }
      } catch {}
      await new Promise((r) => setTimeout(r, 1000));
    }
    if (!healthy) {
      printFailure("", logPath, secrets);
      throw new Error("Server failed to become healthy within 30s");
    }

    // The serial tests sign in as +994550000001 and the database refuses to demote its last admin.
    // This phone has a known test code, so it must never be created as an admin on a hosted database.
    console.log("API: setting up standing admin...");
    const mockRes = await fetch("http://localhost:5000/api/dev/mock-otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: "+994550000001" }) });
    if (!mockRes.ok) throw new Error(`mock-otp failed with HTTP ${mockRes.status}`);
    const { code } = await mockRes.json();
    const verifyRes = await fetch("http://localhost:5000/api/auth/otp/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: "+994550000001", code }) });
    if (!verifyRes.ok) throw new Error(`otp/verify failed with HTTP ${verifyRes.status}`);
    await verifyRes.json();

    const adminSql = "update public.users set role = 'admin' where phone = '+994550000001' returning role;\n";
    const adminRes = spawnSync("docker", ["exec", "-i", "supabase_db_ecommerce-latest", "psql", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres"], { input: adminSql, shell: false, encoding: "utf8", maxBuffer: 10 * 1024 * 1024 });
    if (adminRes.status !== 0) throw new Error(`Standing admin role update failed with code ${adminRes.status}`);
    const adminOut = (adminRes.stdout || "").replace(/\r/g, "").trim();
    if (adminOut !== "admin") throw new Error(`Standing admin expected 'admin', got '${adminOut}'`);

    console.log("API: running api-integration and env-validation...");
    const r5 = spawnSync(CMD_TEST_5, { shell: true, env, encoding: "utf8", maxBuffer: 30 * 1024 * 1024 });
    const res5 = checkTestResults((r5.stdout || "") + (r5.stderr || ""), RUN_5_MAX_SKIPPED);
    let s5Err = null;
    try { await assertServerRunning(serverProc); } catch (e) { s5Err = e; }

    console.log("API: running serial tests...");
    const r6 = spawnSync(CMD_TEST_6, { shell: true, env, encoding: "utf8", maxBuffer: 30 * 1024 * 1024 });
    const res6 = checkTestResults((r6.stdout || "") + (r6.stderr || ""), RUN_6_MAX_SKIPPED);
    let s6Err = null;
    try { await assertServerRunning(serverProc); } catch (e) { s6Err = e; }

    if (res5.line) console.log(res5.line);
    if (res6.line) console.log(res6.line);

    if (!res5.ok || s5Err || r5.status !== 0) {
      printFailure((r5.stdout || "") + (r5.stderr || ""), logPath, secrets);
      throw new Error(`API test run 5 failed: ${res5.error || (s5Err ? s5Err.message : "exit code " + r5.status)}`);
    }
    if (!res6.ok || s6Err || r6.status !== 0) {
      printFailure((r6.stdout || "") + (r6.stderr || ""), logPath, secrets);
      throw new Error(`API test run 6 failed: ${res6.error || (s6Err ? s6Err.message : "exit code " + r6.status)}`);
    }
  } finally {
    if (serverProc) await stopServer(serverProc);
    try { fs.closeSync(logFd); } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
