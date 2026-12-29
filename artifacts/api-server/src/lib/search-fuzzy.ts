import { foldForSearch, searchWords } from "./search-fold";

const PREFIX_PENALTY = 0.02;
const TOKEN_SPLIT_RE = /[^\p{L}\p{N}]+/u;

/** Maximum Damerau-Levenshtein distance allowed for a folded query word. */
export function maxTypoDistance(wordLength: number): number {
  if (wordLength < 4) return 0;
  if (wordLength <= 6) return 1;
  return 2;
}

/** Optimal string alignment distance (insert, delete, substitute, adjacent swap = 1). */
export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = best;
    }
  }
  return dp[m][n];
}

/** Splits text into folded word tokens, ignoring punctuation. */
export function tokenizeForSearch(text: string): string[] {
  return foldForSearch(text).split(TOKEN_SPLIT_RE).filter(Boolean);
}

function bestTokenScore(queryWord: string, tokens: string[], maxDist: number): number {
  let best = 0;
  const qLen = queryWord.length;

  for (const token of tokens) {
    // Whole-word comparison.
    if (Math.abs(token.length - qLen) <= maxDist) {
      const dist = damerauLevenshtein(queryWord, token);
      if (dist <= maxDist) {
        const score = 1 - dist / Math.max(qLen, token.length);
        if (score > best) best = score;
      }
    }

    // Prefix comparison for inflected/longer words (e.g. "qizl" -> "qizili", "hediye" -> "hediyyeler").
    // For 4-letter queries only compare the qLen+1 prefix so a wrong final letter doesn't match unrelated stems.
    if (token.length > qLen) {
      const longer = token.slice(0, qLen + 1);
      const distLong = damerauLevenshtein(queryWord, longer);
      if (distLong <= maxDist) {
        const score = 1 - distLong / longer.length - PREFIX_PENALTY;
        if (score > best) best = score;
      }
      if (qLen >= 5) {
        const same = token.slice(0, qLen);
        const distSame = damerauLevenshtein(queryWord, same);
        if (distSame <= maxDist) {
          const score = 1 - distSame / same.length - PREFIX_PENALTY;
          if (score > best) best = score;
        }
      }
    }
  }

  return best;
}

/** Score for one folded query word against folded text + tokens (0 = no match, 1 = exact substring). */
function wordMatchScore(queryWord: string, foldedText: string, tokens: string[]): number {
  if (foldedText.includes(queryWord)) return 1;
  const maxDist = maxTypoDistance(queryWord.length);
  if (maxDist === 0) return 0;
  return bestTokenScore(queryWord, tokens, maxDist);
}

function matchAllScore(words: string[], text: string): number | null {
  if (!words.length) return null;
  const folded = foldForSearch(text);
  const tokens = folded.split(TOKEN_SPLIT_RE).filter(Boolean);
  let sum = 0;
  for (const w of words) {
    const s = wordMatchScore(w, folded, tokens);
    if (s <= 0) return null;
    sum += s;
  }
  return sum / words.length;
}

/**
 * Scores a candidate product matching every typed word (exact or within typo tolerance).
 * Own-language title matches rank above description/brand/other-language matches, mirroring search_products.
 */
export function scoreFuzzyCandidate(words: string[], ownTitle: string, haystack: string): number | null {
  const hayScore = matchAllScore(words, haystack);
  if (hayScore === null) return null;
  const titleScore = matchAllScore(words, ownTitle);
  return (titleScore !== null ? 2 + titleScore : 1 + hayScore);
}

/** Returns top `limit` fuzzy-matched products, ordered by score desc, title asc, id asc. */
export function rankFuzzyProducts<T>(
  items: T[],
  query: string,
  getFields: (item: T) => { id: string; title: string; haystack: string },
  limit: number,
): T[] {
  const words = searchWords(query);
  if (!words.length || limit <= 0) return [];

  const scored: Array<{ item: T; score: number; title: string; id: string }> = [];
  for (const item of items) {
    const fields = getFields(item);
    const score = scoreFuzzyCandidate(words, fields.title, fields.haystack);
    if (score !== null) scored.push({ item, score, title: fields.title, id: fields.id });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const titleCmp = a.title.localeCompare(b.title);
    if (titleCmp !== 0) return titleCmp;
    return a.id.localeCompare(b.id);
  });

  return scored.slice(0, limit).map((s) => s.item);
}

/** Returns top `limit` fuzzy-matched categories, ordered by score desc, title asc. */
export function rankFuzzyCategories<T>(
  items: T[],
  query: string,
  getTitle: (item: T) => string,
  limit: number,
): T[] {
  const words = searchWords(query);
  if (!words.length || limit <= 0) return [];

  const scored: Array<{ item: T; score: number; title: string }> = [];
  for (const item of items) {
    const title = getTitle(item);
    const score = matchAllScore(words, title);
    if (score !== null) scored.push({ item, score, title });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.title.localeCompare(b.title);
  });

  return scored.slice(0, limit).map((s) => s.item);
}
