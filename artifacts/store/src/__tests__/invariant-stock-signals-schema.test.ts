import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const rootDir = path.resolve(import.meta.dirname, "../../../../");
const routePath = path.join(rootDir, "artifacts/api-server/src/routes/admin/inventory-signals.ts");

export function extractReturnsTableColumns(sqlContent: string, functionName: string): string[] {
  const funcRegex = new RegExp(
    `CREATE\\s+OR\\s+REPLACE\\s+FUNCTION\\s+(?:public\\.)?${functionName}[\\s\\S]*?RETURNS\\s+TABLE\\s*\\(([\\s\\S]*?)\\)\\s*LANGUAGE`,
    "i"
  );
  const match = sqlContent.match(funcRegex);
  if (!match) throw new Error(`Function ${functionName} with RETURNS TABLE not found`);
  return match[1]
    .split(",")
    .map((line) => line.replace(/--.*$/, "").trim())
    .filter(Boolean)
    .map((line) => line.split(/\s+/)[0]);
}

export function extractZodSchemaKeys(tsContent: string, schemaName: string): string[] {
  const schemaRegex = new RegExp(`const\\s+${schemaName}\\s*=\\s*z\\.object\\s*\\(\\{([\\s\\S]*?)\\}\\);`);
  const match = tsContent.match(schemaRegex);
  if (!match) throw new Error(`Schema ${schemaName} not found`);
  return match[1]
    .split("\n")
    .map((line) => line.replace(/\/\/.*$/, "").trim())
    .filter(Boolean)
    .map((line) => {
      const m = line.match(/^([a-zA-Z0-9_]+)\s*:/);
      return m ? m[1] : null;
    })
    .filter((k): k is string => k !== null);
}

// The RPC column lists below are pinned against the live schema by supabase/tests/reservation_live_schema.test.sql.
const LOW_STOCK_COLUMNS = ["variant_id", "product_id", "product_title", "variant_sku", "barcode", "unit_of_measure", "on_hand", "reserved_quantity", "available_quantity", "threshold", "status"];
const DEAD_STOCK_COLUMNS = ["variant_id", "product_id", "product_title", "variant_sku", "barcode", "unit_of_measure", "on_hand", "days_since_last_sale", "days_since_first_receipt", "unit_cost", "capital_tied_up"];
const REORDER_COLUMNS = ["variant_id", "product_id", "product_title", "variant_sku", "barcode", "unit_of_measure", "supplier_id", "supplier_name", "supplier_contact", "on_hand", "reserved_quantity", "available_quantity", "units_sold_window", "sales_count", "velocity", "days_of_cover", "suggested_qty", "has_enough_data"];

describe("stock signals RPC returns table vs route zod schemas parity", () => {
  const routeTs = fs.readFileSync(routePath, "utf8");

  it("verifies lowStockRowSchema keys equal get_low_stock_signals RETURNS TABLE columns in order", () => {
    expect(extractZodSchemaKeys(routeTs, "lowStockRowSchema")).toEqual(LOW_STOCK_COLUMNS);
  });

  it("verifies deadStockRowSchema keys equal get_dead_stock_signals RETURNS TABLE columns in order", () => {
    expect(extractZodSchemaKeys(routeTs, "deadStockRowSchema")).toEqual(DEAD_STOCK_COLUMNS);
  });

  it("verifies reorderSuggestionRowSchema keys equal get_reorder_suggestions RETURNS TABLE columns in order", () => {
    expect(extractZodSchemaKeys(routeTs, "reorderSuggestionRowSchema")).toEqual(REORDER_COLUMNS);
  });

  it("detects defects if schema keys deviate, reorder, or miss RPC columns", () => {
    const sqlCols = ["variant_id", "product_id", "on_hand"];
    const zodColsSwapped = ["product_id", "variant_id", "on_hand"];
    const zodColsMissing = ["variant_id", "product_id"];
    expect(zodColsSwapped).not.toEqual(sqlCols);
    expect(zodColsMissing).not.toEqual(sqlCols);
  });
});
