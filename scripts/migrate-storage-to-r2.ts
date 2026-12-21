/**
 * Backfill existing Supabase Storage objects (product-images, site-assets) to Cloudflare R2
 * and rewrite DB URLs. Idempotent; leaves Supabase objects in place for manual cleanup after verification.
 *
 * Usage:
 *   pnpm exec tsx scripts/migrate-storage-to-r2.ts [--dry-run] [--store-id <uuid>]
 */
import { createClient } from "@supabase/supabase-js";
import { AwsClient } from "aws4fetch";

const UUID_PREFIX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\//i;
const SUPA_MARKER = /\/storage\/v1\/object\/public\/(product-images|site-assets)\/(.+)$/;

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

interface UrlRow {
  table: string;
  column: string;
  id: string;
  store_id: string;
  url: string;
}

async function collectRows(
  supabase: any,
  storeIdFilter: string | null,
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
    let query = supabase.from(spec.table).select(["id", "store_id", ...spec.columns].join(", "));
    if (storeIdFilter) query = query.eq("store_id", storeIdFilter);
    const { data, error } = await query;
    if (error) throw new Error(`Failed reading ${spec.table}: ${error.message}`);
    for (const rec of data ?? []) {
      for (const col of spec.columns) {
        const val = rec[col];
        if (typeof val === "string" && val.includes("/storage/v1/object/public/")) {
          rows.push({ table: spec.table, column: col, id: rec.id, store_id: rec.store_id, url: val });
        }
      }
    }
  }
  return rows;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const storeIdx = args.indexOf("--store-id");
  const storeIdFilter = storeIdx !== -1 ? args[storeIdx + 1] ?? null : null;

  const supaUrl = (process.env.SUPABASE_URL ?? "").trim();
  const supaKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (!supaUrl || !supaKey) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");

  const accountId = (process.env.R2_ACCOUNT_ID ?? "").trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID ?? "").trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY ?? "").trim();
  const bucket = (process.env.R2_BUCKET ?? "").trim();
  const publicUrl = (process.env.R2_PUBLIC_URL ?? "").trim().replace(/\/+$/, "");
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicUrl) {
    throw new Error("R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, and R2_PUBLIC_URL are required");
  }

  const supabase = createClient(supaUrl, supaKey, { auth: { persistSession: false } });
  const aws = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: "auto" });
  const endpoint = `https://${accountId}.r2.cloudflarestorage.com/${encodeURIComponent(bucket)}`;
  const encodeKey = (k: string) => k.split("/").map(encodeURIComponent).join("/");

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
      const nextUrl = `${publicUrl}/${target.r2Key}`;
      if (dryRun) {
        console.log(`[dry-run] ${row.table}.${row.column} (${row.id}): ${target.bucket}/${target.oldPath} -> ${nextUrl}`);
        migrated += 1;
        continue;
      }

      const objectUrl = `${endpoint}/${encodeKey(target.r2Key)}`;
      const headRes = await fetch(await aws.sign(objectUrl, { method: "HEAD" }));
      if (headRes.status === 404) {
        const { data: blob, error: dlErr } = await supabase.storage.from(target.bucket).download(target.oldPath);
        if (dlErr || !blob) throw new Error(dlErr?.message ?? "Download returned empty");
        const buf = new Uint8Array(await blob.arrayBuffer());
        const putReq = await aws.sign(objectUrl, {
          method: "PUT",
          headers: {
            "Content-Type": blob.type || "application/octet-stream",
            "Cache-Control": "public, max-age=31536000, immutable",
          },
          body: buf,
        });
        const putRes = await fetch(putReq);
        if (!putRes.ok) throw new Error(`R2 PutObject failed (${putRes.status})`);
      } else if (!headRes.ok) {
        throw new Error(`R2 HeadObject failed (${headRes.status})`);
      }

      const { error: upErr } = await supabase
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
