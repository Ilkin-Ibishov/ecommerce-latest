// S16 launch preflight (read-only). Usage:
//   DATABASE_URL=postgresql://... API_URL=https://api.example.com node scripts/launch/preflight.mjs
// Needs psql on PATH. Opens the database in a read-only session, checks that every migration in
// supabase/migrations is applied, that RLS and grants look right (preflight.sql), and that the API
// answers /api/healthz. Prints the connection host only, never the password. Exit 1 on any problem.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");
const dbUrl = process.env.DATABASE_URL ?? "";
const apiUrl = (process.env.API_URL ?? "").replace(/\/+$/, "");
const problems = [];
const notes = [];

// Connection details go to psql through PG* variables, so the password is not in the process list.
function pgEnv(url) {
  const u = new URL(url);
  const env = { ...process.env, PGHOST: u.hostname, PGPORT: u.port || "5432", PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: decodeURIComponent(u.pathname.slice(1)) || "postgres",
    PGOPTIONS: "-c default_transaction_read_only=on" };
  const sslmode = u.searchParams.get("sslmode");
  if (sslmode) env.PGSSLMODE = sslmode;
  return env;
}

// Every query runs inside BEGIN READ ONLY as well, because a connection pooler may drop PGOPTIONS.
function psql(sql) {
  const r = spawnSync("psql", ["-X", "-q", "-At", "-v", "ON_ERROR_STOP=1"], {
    input: `begin read only;\n${sql}\nrollback;\n`,
    encoding: "utf8",
    env: pgEnv(dbUrl),
    maxBuffer: 20 * 1024 * 1024,
  });
  if (r.error) throw new Error(`psql could not run (is it installed and on PATH?): ${r.error.message}`);
  if (r.status !== 0) throw new Error(`psql failed: ${(r.stderr || "").trim()}`);
  return r.stdout.split("\n").map((l) => l.trim()).filter(Boolean);
}

async function main() {
  if (!dbUrl) throw new Error("Set DATABASE_URL to the store database (the direct or pooler URL)");
  console.log(`Database host: ${new URL(dbUrl).hostname}`);

  const files = fs.readdirSync(path.join(repo, "supabase/migrations")).filter((f) => /^\d+_.*\.sql$/.test(f));
  const applied = new Set(psql("select version from supabase_migrations.schema_migrations;"));
  const missing = files.map((f) => f.split("_")[0]).filter((v) => !applied.has(v));
  console.log(`Migrations: ${files.length} in the repo, ${applied.size} applied`);
  for (const v of missing) problems.push(`migration_missing | ${v}`);

  for (const line of psql(fs.readFileSync(path.join(here, "preflight.sql"), "utf8"))) {
    (line.startsWith("note_") ? notes : problems).push(line);
  }

  if (apiUrl) {
    try {
      const res = await fetch(`${apiUrl}/api/healthz`, { signal: AbortSignal.timeout(10_000) });
      console.log(`API health: ${res.status}`);
      if (res.status !== 200) problems.push(`api_health | ${res.status}`);
    } catch (err) {
      problems.push(`api_health | ${err instanceof Error ? err.message : String(err)}`);
    }
  } else {
    notes.push("note_api | API_URL not set, API health not checked");
  }

  for (const n of notes) console.log(`NOTE  ${n}`);
  for (const p of problems) console.log(`FAIL  ${p}`);
  console.log(problems.length === 0 ? "Preflight passed" : `Preflight failed: ${problems.length} problem(s)`);
  process.exit(problems.length === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(`Preflight could not finish: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(2);
});
