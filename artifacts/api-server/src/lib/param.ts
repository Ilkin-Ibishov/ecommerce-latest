import type { Request } from "express";

import { UUID_RE } from "@workspace/common";

export { UUID_RE };

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

/** Normalize an Express param value (`string | string[] | undefined`) to a single string. */
export function normalizeParam(raw: string | string[] | undefined): string {
  return Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? "");
}

/** Express types a path param as `string | string[]`; routes here only ever want the single string. */
export function param(req: Pick<Request, "params">, name: string): string {
  const v = req.params[name] as string | string[] | undefined;
  return Array.isArray(v) ? v[0] : (v as string);
}
