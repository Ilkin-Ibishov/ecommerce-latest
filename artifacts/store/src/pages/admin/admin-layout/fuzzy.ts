/**
 * Small fuzzy matcher for the command palette. Letters are folded (Azerbaijani ə ı ş ç ö ü ğ,
 * Russian ё, accents, case) so "sifaris" finds "Sifarişlər". Returns null when the query does not
 * match; otherwise a score where higher is better: a prefix beats a word start, which beats
 * letters spread through the label.
 */
const FOLD: Record<string, string> = { ə: "e", ı: "i", ё: "е" };

export function foldText(text: string): string {
  return text
    .toLocaleLowerCase("az")
    .replace(/[əıё]/g, (ch) => FOLD[ch] ?? ch)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

export function fuzzyScore(query: string, label: string): number | null {
  const q = foldText(query.trim());
  if (!q) return 0;
  const l = foldText(label);
  if (l.startsWith(q)) return 1000 - l.length;
  const wordStart = l.indexOf(` ${q}`);
  if (wordStart >= 0) return 800 - wordStart;
  const inside = l.indexOf(q);
  if (inside >= 0) return 600 - inside;

  // Letters in order, possibly apart: reward runs of consecutive letters.
  let score = 0;
  let run = 0;
  let from = 0;
  for (const ch of q) {
    if (ch === " ") continue;
    const at = l.indexOf(ch, from);
    if (at < 0) return null;
    run = at === from ? run + 1 : 1;
    score += run * 2 - (at - from);
    from = at + 1;
  }
  return Math.max(1, 300 + score - l.length);
}
