import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import net from "node:net";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { sanitize } from "./redact.mjs";

const CMD_SEED = "pnpm run seed:test";
const CMD_BUILD = "pnpm --filter @workspace/api-server run build";
const CMD_TEST_5 = "pnpm exec vitest --run --project api-integration --project env-validation --maxWorkers=2 --minWorkers=1";
const CMD_TEST_6 = "pnpm --filter @workspace/api-server exec vitest --run --config vitest.config.serial.ts";
// Run 5 skips four tests in coupons.test.ts, whose setup fails (test.yml skips them too), and the live
// control-plane check in sec005-007-p2. More skips can mean that the server died: those tests skip.
const RUN_5_MAX_SKIPPED = 5, RUN_6_MAX_SKIPPED = 0;

export function assertNoEnvFiles() {
  const files = [".env", ".env.test", "scripts/.env", "artifacts/api-server/.env", "artifacts/api-server/.env.test"];
  for (const f of files) if (fs.existsSync(f)) throw new Error(`Found ${f}. Remove it or run with --skip-api.`);
}

function printFailure(cmdOutputs, logFile, secrets) {
  for (const out of Array.isArray(cmdOutputs) ? cmdOutputs : [cmdOutputs]) {
    if (out) console.error(sanitize(out.split("\n").slice(-150).join("\n"), secrets));
  }
  if (logFile && fs.existsSync(logFile)) {
    try {
      const s = fs.readFileSync(logFile, "utf8").split("\n").slice(-40).join("\n");
      if (s.trim()) console.error("--- Server log (last 40 lines) ---\n" + sanitize(s, secrets));
    } catch {}
  }
}

const checkPortFree = (host, port) => new Promise((resolve, reject) => {
  const s = net.connect({ host, port }).setTimeout(1000);
  s.once("connect", () => { s.destroy(); reject(new Error(`Port ${port} on ${host} is in use. Run with --skip-api.`)); })
   .once("error", () => { s.destroy(); resolve(); }).once("timeout", () => { s.destroy(); resolve(); });
});

const isStopped = (p) => !p || p.exitCode !== null || p.signalCode !== null;
const exitDesc = (p) => (p.signalCode ? `signal ${p.signalCode}` : `code ${p.exitCode}`);
async function stopServer(proc) {
  if (isStopped(proc)) return;
  return new Promise((resolve) => {
    let t = null;
    const onExit = () => { if (t) clearTimeout(t); resolve(); };
    proc.once("exit", onExit);
    proc.kill();
    t = setTimeout(() => { try { proc.kill("SIGKILL"); } catch {} if (isStopped(proc)) onExit(); }, 5000);
  });
}

function buildChildEnv({ apiUrl, anonKey, serviceRoleKey, sessionSecret }) {
  const env = {};
  // Strip DOTENV_* so DOTENV_CONFIG_PATH / DOTENV_CONFIG_OVERRIDE cannot make seed's dotenv/config overwrite local URL/key with a hosted project.
  const filter = /^(VITE_|SUPABASE_|CONTROL_PLANE_|PLATFORM_|STORE_|ULTRAMSG_|DATABASE_URL|BOOTSTRAP_|ADMIN_PHONE|API_URL|E2E_|OTP_|AUTH_|MESSAGING_|DOTENV_)/i;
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
  return skipped > maxSkipped ? { ok: false, line: clean, error: `Skipped ${skipped} tests (max allowed: ${maxSkipped})` } : { ok: true, line: clean };
}

async function assertServerRunning(proc) {
  let lastErr = null;
  for (let i = 0; i < 5; i++) {
    if (isStopped(proc)) throw new Error(`Server exited with ${exitDesc(proc)}`);
    try {
      const res = await fetch("http://localhost:5000/api/healthz");
      if (res.ok) return;
      lastErr = new Error(`Server health check HTTP ${res.status}`);
    } catch (e) { lastErr = e; }
    await new Promise((r) => setTimeout(r, 500));
  }
  if (isStopped(proc)) throw new Error(`Server exited with ${exitDesc(proc)}`);
  throw lastErr || new Error("Server health check failed");
}

export async function runApiTests({ apiUrl, anonKey, serviceRoleKey }) {
  const host = new URL(apiUrl).hostname;
  if (host !== "127.0.0.1" && host !== "localhost") throw new Error(`API_URL hostname ${host} is neither 127.0.0.1 nor localhost`);
  assertNoEnvFiles();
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
  const logPath = path.join(tmpDir, "server.log"), logFd = fs.openSync(logPath, "w");
  let serverProc = null;
  try {
    await checkPortFree("127.0.0.1", 5000);
    await checkPortFree("::1", 5000);
    console.log("API: starting server...");
    serverProc = spawn(process.execPath, ["--enable-source-maps", "./dist/index.mjs"], {
      cwd: "artifacts/api-server", env, shell: false, stdio: ["ignore", logFd, logFd],
    });
    let healthy = false;
    // Check our child's log for "Server listening" before hitting port 5000 so we never talk to another server that started meanwhile.
    for (let i = 0; i < 30; i++) {
      if (isStopped(serverProc)) {
        printFailure("", logPath, secrets);
        throw new Error(`Server process exited prematurely with ${exitDesc(serverProc)}`);
      }
      if (fs.readFileSync(logPath, "utf8").includes("Server listening")) {
        try {
          const res = await fetch("http://localhost:5000/api/healthz");
          if (res.ok && !isStopped(serverProc)) { healthy = true; break; }
        } catch {}
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    if (!healthy) {
      printFailure("", logPath, secrets);
      throw new Error("Server failed to become healthy within 30s");
    }

    // The serial tests sign in as this admin, and the database refuses to demote its last admin. The phone
    // has a known test code: NEVER create it as an admin on a hosted database, and never in the seed.
    console.log("API: setting up standing admin...");
    try {
      const mRes = await fetch("http://localhost:5000/api/dev/mock-otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: "+994550000001" }) });
      if (!mRes.ok) throw new Error(`mock-otp failed with HTTP ${mRes.status}`);
      const { code } = await mRes.json();
      const vRes = await fetch("http://localhost:5000/api/auth/otp/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: "+994550000001", code }) });
      if (!vRes.ok) throw new Error(`otp/verify failed with HTTP ${vRes.status}`);
      await vRes.json();
      const aSql = "update public.users set role = 'admin' where phone = '+994550000001' returning role;\n";
      const aRes = spawnSync("docker", ["exec", "-i", "supabase_db_ecommerce-latest", "psql", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres"], { input: aSql, shell: false, encoding: "utf8", maxBuffer: 10 * 1024 * 1024 });
      if (aRes.status !== 0) throw new Error(`Standing admin role update failed with code ${aRes.status}`);
      const aOut = (aRes.stdout || "").replace(/\r/g, "").trim();
      if (aOut !== "admin") throw new Error(`Standing admin expected 'admin', got '${aOut}'`);
    } catch (e) {
      printFailure("", logPath, secrets);
      throw e;
    }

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
    const fails = [], reasons = [];
    if (!res5.ok || s5Err || r5.status !== 0) {
      fails.push((r5.stdout || "") + (r5.stderr || ""));
      reasons.push(`run 5 failed: ${res5.error || (s5Err ? s5Err.message : "exit code " + r5.status)}`);
    }
    if (!res6.ok || s6Err || r6.status !== 0) {
      fails.push((r6.stdout || "") + (r6.stderr || ""));
      reasons.push(`run 6 failed: ${res6.error || (s6Err ? s6Err.message : "exit code " + r6.status)}`);
    }
    if (reasons.length > 0) {
      printFailure(fails, logPath, secrets);
      throw new Error(`API test ${reasons.join("; ")}`);
    }
  } finally {
    if (serverProc) await stopServer(serverProc);
    try { fs.closeSync(logFd); } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
