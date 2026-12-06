import crypto from "node:crypto";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { redactText } from "./redact.mjs";

const STORE_STATUS = "pnpm exec supabase status --workdir . -o env";
const STANDING_USERS = [
  { phone: "+994550000001", role: "admin" },
  { phone: "+994550000002", role: "staff" },
];

function assertLocalUrl(url, label) {
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error(`${label} is not a valid URL`);
  }
  if (host !== "127.0.0.1" && host !== "localhost") {
    throw new Error(`${label} host '${host}' is neither 127.0.0.1 nor localhost`);
  }
}

function exportEnv() {
  const githubEnv = process.env.GITHUB_ENV;
  if (!githubEnv) throw new Error("GITHUB_ENV is not set");

  const res = spawnSync(STORE_STATUS, { shell: true, encoding: "utf8", maxBuffer: 10 * 1024 * 1024 });
  if (res.status !== 0) {
    console.error(redactText((res.stdout || "") + (res.stderr || "")));
    throw new Error(`supabase status failed with exit code ${res.status}`);
  }

  const parsed = Object.fromEntries(
    [...(res.stdout || "").matchAll(/^\s*([A-Za-z0-9_]+)=(.*)$/gm)].map(([, k, v]) => [
      k,
      v.trim().replace(/^["']|["']$/g, ""),
    ]),
  );

  const { API_URL, ANON_KEY, SERVICE_ROLE_KEY } = parsed;
  if (!API_URL || !ANON_KEY || !SERVICE_ROLE_KEY) {
    throw new Error("Missing API_URL, ANON_KEY, or SERVICE_ROLE_KEY from supabase status");
  }
  assertLocalUrl(API_URL, "API_URL");

  const sessionSecret = crypto.randomBytes(32).toString("hex");
  for (const secret of [ANON_KEY, SERVICE_ROLE_KEY, sessionSecret]) {
    console.log(`::add-mask::${secret}`);
  }

  const lines = [
    `SUPABASE_URL=${API_URL}`,
    `VITE_SUPABASE_URL=${API_URL}`,
    `SUPABASE_ANON_KEY=${ANON_KEY}`,
    `VITE_SUPABASE_ANON_KEY=${ANON_KEY}`,
    `SUPABASE_SERVICE_ROLE_KEY=${SERVICE_ROLE_KEY}`,
    `SESSION_SECRET=${sessionSecret}`,
  ];
  fs.appendFileSync(githubEnv, `${lines.join("\n")}\n`, "utf8");
  console.log(`Exported local Supabase env (${API_URL}) to GITHUB_ENV`);
}

async function promoteUsers() {
  const supabaseUrl = process.env.SUPABASE_URL || "";
  assertLocalUrl(supabaseUrl, "SUPABASE_URL");

  for (const { phone, role } of STANDING_USERS) {
    const mRes = await fetch("http://localhost:5000/api/dev/mock-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone }),
    });
    if (!mRes.ok) throw new Error(`mock-otp failed for ${phone} with HTTP ${mRes.status}`);
    const { code } = await mRes.json();

    const vRes = await fetch("http://localhost:5000/api/auth/otp/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone, code }),
    });
    if (!vRes.ok) throw new Error(`otp/verify failed for ${phone} with HTTP ${vRes.status}`);
    await vRes.json();

    const sql = `update public.users set role = '${role}' where phone = '${phone}' returning role;\n`;
    const dbRes = spawnSync(
      "docker",
      [
        "exec", "-i", "supabase_db_ecommerce-latest",
        "psql", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres",
      ],
      { input: sql, shell: false, encoding: "utf8", maxBuffer: 10 * 1024 * 1024 },
    );
    if (dbRes.status !== 0) {
      throw new Error(`Role update failed for ${phone} (exit ${dbRes.status}): ${redactText(dbRes.stderr || "")}`);
    }
    const out = (dbRes.stdout || "").replace(/\r/g, "").trim();
    if (out !== role) {
      throw new Error(`Standing user ${phone} expected role '${role}', got '${out}'`);
    }
    console.log(`Standing ${role} ready: ${phone}`);
  }
}

const cmd = process.argv[2];
if (cmd === "export-env") {
  exportEnv();
} else if (cmd === "promote-users") {
  promoteUsers().catch((err) => {
    console.error(redactText(err.message || String(err)));
    process.exitCode = 1;
  });
} else {
  console.error("Usage: node scripts/db/ci-bootstrap-local.mjs <export-env|promote-users>");
  process.exitCode = 2;
}
