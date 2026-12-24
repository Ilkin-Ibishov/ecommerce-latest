// #673: the letters a shop window search treats as one, the same as search_products and counter_lookup in the database.
// Folded before lowercasing, so I, İ, ı and i are one letter whatever the runtime's locale.
const FROM = "ƏəIİıŞşÇçÖöÜüĞğЁё";
const TO = "eeiiissccoouuggее";
const MAP = new Map([...FROM].map((ch, i) => [ch, TO[i]]));

/** Text as a search compares it: Azerbaijani letters folded, then lower case. */
export function foldForSearch(text: string): string {
  let out = "";
  for (const ch of text) out += MAP.get(ch) ?? ch;
  return out.toLowerCase();
}

/** The typed words, folded; empty when nothing was typed. */
export function searchWords(query: string): string[] {
  return foldForSearch(query).split(/\s+/).filter(Boolean);
}

/** True when every typed word appears somewhere in the text, in any order. */
export function matchesAllWords(text: string, words: string[]): boolean {
  if (!words.length) return false;
  const hay = foldForSearch(text);
  return words.every((w) => hay.includes(w));
}
