/** CSV parsing and column mapping for the admin product import (#257). Runs in the browser. */

export const IMPORT_FIELDS = [
  "sku", "name", "price", "compare_at_price", "cost", "cost_free", "stock", "track_stock", "category", "brand",
  "description", "image_urls", "handle", "option1_name", "option1_value", "option2_name", "option2_value", "option3_name", "option3_value", "name_ru", "name_en", "description_ru", "description_en",
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

// Header aliases, lower-cased and stripped of non-alphanumerics. Includes the Shopify product export names.
const ALIASES: Record<ImportField, string[]> = {
  sku: ["sku", "variantsku", "kod", "artikul"],
  name: ["name", "title", "ad", "mehsul", "mehsuladi", "наименование", "название"],
  price: ["price", "variantprice", "qiymet", "цена"],
  compare_at_price: ["compareatprice", "variantcompareatprice", "kohneqiymet", "originalprice"],
  cost: ["cost", "costpergram", "variantcostperitem", "costprice", "maya", "mayadeyeri"],
  cost_free: ["costfree", "pulsuz"],
  stock: ["stock", "quantity", "variantinventoryqty", "qty", "qaliq", "stok", "остаток"],
  track_stock: ["trackstock", "variantinventorytracker"],
  category: ["category", "categories", "type", "producttype", "kateqoriya", "категория"],
  brand: ["brand", "vendor", "marka", "бренд"],
  description: ["description", "bodyhtml", "tesvir", "описание"],
  image_urls: ["imageurls", "imagesrc", "images", "sekil", "sekiller"],
  handle: ["handle", "qrup", "group"],
  option1_name: ["option1name", "secim1ad"],
  option1_value: ["option1value", "secim1deyer"],
  option2_name: ["option2name", "secim2ad"],
  option2_value: ["option2value", "secim2deyer"],
  option3_name: ["option3name", "secim3ad"],
  option3_value: ["option3value", "secim3deyer"],
  name_ru: ["nameru", "titleru"],
  name_en: ["nameen", "titleen"],
  description_ru: ["descriptionru"],
  description_en: ["descriptionen"],
};

const AZ: Record<string, string> = { "ə": "e", "ı": "i", "ö": "o", "ü": "u", "ş": "s", "ç": "c", "ğ": "g" };
const norm = (h: string) => h.toLocaleLowerCase("az").replace(/[əıöüşçğ]/g, (c) => AZ[c]).replace(/[^a-z0-9а-я]/g, "");

export function guessMapping(headers: string[]): Record<number, ImportField | ""> {
  const used = new Set<ImportField>();
  const out: Record<number, ImportField | ""> = {};
  headers.forEach((h, i) => {
    const key = norm(h);
    const hit = IMPORT_FIELDS.find((f) => !used.has(f) && ALIASES[f].includes(key));
    if (hit) used.add(hit);
    out[i] = hit ?? "";
  });
  return out;
}

/** Parses CSV text (quotes, doubled quotes, CRLF, BOM). The delimiter is `;` or `,` or tab, whichever the header uses most. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delim = [";", "\t", ","].map((d) => [d, firstLine.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === delim) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((v) => v.trim() !== "")) rows.push(row);
  return rows;
}

export function applyMapping(rows: string[][], mapping: Record<number, ImportField | "">): Array<Record<string, string>> {
  return rows.map((cells) => {
    const out: Record<string, string> = {};
    Object.entries(mapping).forEach(([i, field]) => {
      if (field) out[field] = (cells[Number(i)] ?? "").trim();
    });
    return out;
  });
}

export const TEMPLATE_CSV =
  "\uFEFF" + [
    "sku,name,price,compare_at_price,cost,stock,track_stock,category,brand,description,image_urls,handle,option1_name,option1_value",
    'TSH-001,Pambıq köynək,29.90,39.90,12,50,true,Geyim > Köynəklər,Zara,"Yumşaq, 100% pambıq",https://example.com/1.jpg,,,',
    "MUG-002,Fincan,8,,3,120,true,Mətbəx,,,,,,",
    "TEE-R,Futbolka,19,,7,10,true,Geyim,,,,tee,Rəng,Qırmızı",
    "TEE-B,,19,,7,5,true,,,,,tee,Rəng,Mavi",
  ].join("\n");
