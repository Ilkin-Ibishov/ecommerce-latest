/**
 * Backfill existing Supabase Storage objects (product-images, site-assets) to Cloudflare R2
 * and rewrite DB URLs. Idempotent; leaves Supabase objects in place for manual cleanup after verification.
 *
 * Usage:
 *   pnpm exec tsx artifacts/api-server/src/scripts/migrate-storage-to-r2.ts [--dry-run] [--store-id <uuid>]
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminSupabase } from "../lib/supabase";
import { PLATFORM_SCOPE } from "../lib/service-scope";
import { config } from "../lib/config";
import { createR2Client } from "../lib/r2-client";

const UUID_PREFIX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\//i;
const SUPA_MARKER = /\/storage\/v1\/object\/public\/(product-images|site-assets)\/(.+)$/;
const PAGE_SIZE = 1000;

export interface MigrationTarget {
  bucket: "product-images" | "site-assets";
  oldPath: string;
  r2Key: string;
}

export function buildTargetR2Key(url: string, storeId: string): MigrationTarget | null {
  const cleanUrl = url.split(/[?#]/)[0] ?? "";
  const match = cleanUrl.match(SUPA_MARKER);
  if (!match) return null;
  const bucket = match[1] as "product-images" | "site-assets";
  let oldPath: string;
  try {
    oldPath = decodeURIComponent(match[2]);
  } catch {
    return null;
  }
  if (!oldPath || oldPath.split("/").some((s) => s === "." || s === ".." || s === "")) return null;
  if (oldPath.toLowerCase().startsWith(`${storeId.toLowerCase()}/`)) {
    return { bucket, oldPath, r2Key: oldPath };
  }
  if (!UUID_PREFIX.test(oldPath)) {
    return { bucket, oldPath, r2Key: `${storeId}/${oldPath}` };
  }
  return null;
}

export interface UrlRow {
  table: string;
  column: string;
  id: string;
  store_id: string;
  url: string;
}

export async function collectRows(
  supabase: SupabaseClient,
  storeIdFilter: string | null,
  pageSize = PAGE_SIZE,
): Promise<UrlRow[]> {
  const specs: Array<{ table: string; columns: string[] }> = [
    { table: "product_images", columns: ["url"] },
    { table: "site_settings", columns: ["logo_url", "favicon_url"] },
    { table: "categories", columns: ["icon_url"] },
    { table: "banners", columns: ["image_url"] },
    { table: "brand_entries", columns: ["logo_url"] },
  ];

  const rows: UrlRow[] = [];
  for (const spec of specs) {
    for (let from = 0; ; from += pageSize) {
      let query = supabase
        .from(spec.table)
        .select(["id", "store_id", ...spec.columns].join(", "))
        .order("id", { ascending: true })
        .range(from, from + pageSize - 1);
      if (storeIdFilter) query = query.eq("store_id", storeIdFilter);
      const { data, error } = await query;
      if (error) throw new Error(`Failed reading ${spec.table}: ${error.message}`);
      const page = (data ?? []) as unknown as Array<Record<string, unknown>>;
      for (const rec of page) {
        const id = String(rec.id ?? "");
        const storeId = String(rec.store_id ?? "");
        for (const col of spec.columns) {
          const val = rec[col];
          if (typeof val === "string" && val.includes("/storage/v1/object/public/")) {
            rows.push({ table: spec.table, column: col, id, store_id: storeId, url: val });
          }
        }
      }
      if (page.length < pageSize) break;
    }
  }
  return rows;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const storeIdx = args.indexOf("--store-id");
  const storeIdFilter = storeIdx !== -1 ? args[storeIdx + 1] ?? null : null;

  if (!config.supabase.url.trim()) throw new Error("SUPABASE_URL is required");

  const r2Cfg = config.r2;
  if (!r2Cfg) throw new Error("R2_* environment variables are required");

  // Reads and storage across stores; each row's update runs under its own store (#367: the database refuses a
  // service-role write that names no store).
  const supabase = getAdminSupabase(PLATFORM_SCOPE);
  const storeClients = new Map<string, SupabaseClient>();
  const clientFor = (storeId: string): SupabaseClient => {
    let client = storeClients.get(storeId);
    if (!client) storeClients.set(storeId, (client = getAdminSupabase(storeId)));
    return client;
  };
  const r2 = createR2Client(r2Cfg);

  const rows = await collectRows(supabase, storeIdFilter);
  let migrated = 0;
  let skipped = 0;
  let failed = 0;

  for (const row of rows) {
    const target = buildTargetR2Key(row.url, row.store_id);
    if (!target) {
      skipped += 1;
      continue;
    }
    try {
      const nextUrl = `${r2.publicUrl}/${target.r2Key}`;
      if (dryRun) {
        console.log(`[dry-run] ${row.table}.${row.column} (${row.id}): ${target.bucket}/${target.oldPath} -> ${nextUrl}`);
        migrated += 1;
        continue;
      }

      const exists = await r2.headObject(target.r2Key);
      if (!exists) {
        const { data: blob, error: dlErr } = await supabase.storage.from(target.bucket).download(target.oldPath);
        if (dlErr || !blob) throw new Error(dlErr?.message ?? "Download returned empty");
        const buf = new Uint8Array(await blob.arrayBuffer());
        await r2.putObject(target.r2Key, buf, blob.type || "application/octet-stream");
      }

      const { error: upErr } = await clientFor(row.store_id)
        .from(row.table)
        .update({ [row.column]: nextUrl })
        .eq("id", row.id)
        .eq("store_id", row.store_id);
      if (upErr) throw new Error(`DB update failed: ${upErr.message}`);
      migrated += 1;
    } catch (err) {
      failed += 1;
      console.error(`Failed ${row.table}.${row.column} (${row.id}):`, err instanceof Error ? err.message : err);
    }
  }

  console.log(JSON.stringify({ dryRun, total: rows.length, migrated, skipped, failed }));
  if (failed > 0) process.exitCode = 1;
}

if (process.argv[1]?.endsWith("migrate-storage-to-r2.ts")) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
