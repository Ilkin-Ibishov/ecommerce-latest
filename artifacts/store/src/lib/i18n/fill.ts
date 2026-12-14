/** Puts values into a message's "{name}" placeholders, e.g. fill("{count} məhsul", { count: 3 }). */
export function fill(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}
