import type { BoxPartLine } from "./types";

// S13: the parts of a gift box, listed under its line at the till and on the receipt, without prices.
export function BoxPartsNote({ parts, label, className = "text-xs text-muted-foreground" }: {
  parts: BoxPartLine[] | null | undefined;
  label: string;
  className?: string;
}) {
  if (!parts || parts.length === 0) return null;
  return <p className={className}>{label}: {parts.map((p) => `${p.title} × ${p.quantity}`).join(", ")}</p>;
}
