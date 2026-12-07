import type { Request } from "express";

/** Express types a path param as `string | string[]`; routes here only ever want the single string. */
export function param(req: Pick<Request, "params">, name: string): string {
  const v = req.params[name] as string | string[] | undefined;
  return Array.isArray(v) ? v[0] : (v as string);
}
