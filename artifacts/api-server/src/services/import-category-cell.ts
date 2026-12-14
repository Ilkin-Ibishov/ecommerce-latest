/** How the product import reads a category cell (S12b, design note categories-and-delivery-methods.md §2 rule 12). */

export function categoryKey(name: string): string {
  return name.trim().toLocaleLowerCase("az");
}

/** "Main > Sub" or "Name" as its parts; null when a part is empty or there are more than two levels. */
export function categoryPath(cell: string): { main: string; sub?: string } | null {
  const parts = cell.split(">").map((p) => p.trim());
  if (parts.length > 2 || parts.some((p) => !p)) return null;
  return parts.length === 2 ? { main: parts[0], sub: parts[1] } : { main: parts[0] };
}

/** The lookup key of a category cell: a name alone, or "main>sub" for a path. */
export function categoryCellKey(cell: string): string {
  const path = categoryPath(cell);
  if (!path) return categoryKey(cell);
  return path.sub ? `${categoryKey(path.main)}>${categoryKey(path.sub)}` : categoryKey(path.main);
}
