import { foldForSearch } from "./search-fold";

const PREFIX_PENALTY = 0.02;
const TOKEN_SPLIT_RE = /[^\p{L}\p{N}]+/u;
export const MAX_FUZZY_QUERY_LENGTH = 80;
export const MAX_FUZZY_WORDS = 5;
export const MAX_DP_WORD_LENGTH = 32;

const ROW_CAPACITY = MAX_DP_WORD_LENGTH + 2;
let sharedPrevPrev = new Int32Array(ROW_CAPACITY);
let sharedPrev = new Int32Array(ROW_CAPACITY);
let sharedCurr = new Int32Array(ROW_CAPACITY);

/** Maximum Damerau-Levenshtein distance allowed for a folded query word. */
export function maxTypoDistance(wordLength: number): number {
  if (wordLength < 4 || wordLength > MAX_DP_WORD_LENGTH) return 0;
  return wordLength <= 6 ? 1 : 2;
}

/**
 * Optimal string alignment distance (insert, delete, substitute, adjacent swap = 1).
 * Uses 3 rolling 1D rows and exits early with `maxDist + 1` once every cell in a row exceeds `maxDist`.
 */
export function damerauLevenshtein(a: string, b: string, maxDist = Number.POSITIVE_INFINITY): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > maxDist) return maxDist + 1;
  if (m === 0) return n <= maxDist ? n : maxDist + 1;
  if (n === 0) return m <= maxDist ? m : maxDist + 1;

  const useShared = n < ROW_CAPACITY;
  let prevPrev = useShared ? sharedPrevPrev : new Int32Array(n + 1);
  let prev = useShared ? sharedPrev : new Int32Array(n + 1);
  let curr = useShared ? sharedCurr : new Int32Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    let rowMin = i;
    const ai = a.charCodeAt(i - 1);
    const aiPrev = i > 1 ? a.charCodeAt(i - 2) : -1;
    for (let j = 1; j <= n; j++) {
      const bj = b.charCodeAt(j - 1);
      let best = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + (ai === bj ? 0 : 1));
      if (i > 1 && j > 1 && ai === b.charCodeAt(j - 2) && aiPrev === bj) {
        best = Math.min(best, prevPrev[j - 2] + 1);
      }
      curr[j] = best;
      if (best < rowMin) rowMin = best;
    }
    if (rowMin > maxDist) return maxDist + 1;
    const tmp = prevPrev;
    prevPrev = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n] <= maxDist ? prev[n] : maxDist + 1;
}

/** Splits text into folded word tokens, ignoring punctuation. */
export function tokenizeForSearch(text: string): string[] {
  return foldForSearch(text).split(TOKEN_SPLIT_RE).filter(Boolean);
}

/** Caps query length (dropping a mid-word cut), splits on punctuation, deduplicates, and limits word count. */
export function extractFuzzyWords(query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  let capped = trimmed.slice(0, MAX_FUZZY_QUERY_LENGTH);
  if (trimmed.length > MAX_FUZZY_QUERY_LENGTH && !TOKEN_SPLIT_RE.test(trimmed[MAX_FUZZY_QUERY_LENGTH])) {
    capped = capped.replace(/[\p{L}\p{N}]+$/u, "");
  }
  if (!capped) return [];
  const unique = new Set<string>();
  for (const token of tokenizeForSearch(capped)) {
    unique.add(token);
    if (unique.size >= MAX_FUZZY_WORDS) break;
  }
  return [...unique];
}

function bestTokenScore(queryWord: string, tokens: Set<string>, maxDist: number): number {
  let best = 0;
  const qLen = queryWord.length;
  for (const token of tokens) {
    if (token.length > MAX_DP_WORD_LENGTH) continue;
    if (Math.abs(token.length - qLen) <= maxDist) {
      const dist = damerauLevenshtein(queryWord, token, maxDist);
      if (dist <= maxDist) best = Math.max(best, 1 - dist / Math.max(qLen, token.length));
    }
    // Prefix match for inflected words ("qizl" -> "qizili"); 4-letter queries check qLen+1 only to curb noise.
    if (token.length > qLen) {
      const longer = token.slice(0, qLen + 1);
      const distLong = damerauLevenshtein(queryWord, longer, maxDist);
      if (distLong <= maxDist) best = Math.max(best, 1 - distLong / longer.length - PREFIX_PENALTY);
      if (qLen >= 5) {
        const same = token.slice(0, qLen);
        const distSame = damerauLevenshtein(queryWord, same, maxDist);
        if (distSame <= maxDist) best = Math.max(best, 1 - distSame / same.length - PREFIX_PENALTY);
      }
    }
  }
  return best;
}

function wordMatchScore(queryWord: string, foldedText: string, tokens: Set<string>): number {
  if (foldedText.includes(queryWord)) return 1;
  const maxDist = maxTypoDistance(queryWord.length);
  return maxDist === 0 ? 0 : bestTokenScore(queryWord, tokens, maxDist);
}

function matchAllScore(words: string[], text: string): number | null {
  if (!words.length) return null;
  const folded = foldForSearch(text);
  const tokens = new Set(folded.split(TOKEN_SPLIT_RE).filter(Boolean));
  let sum = 0;
  for (const w of words) {
    const s = wordMatchScore(w, folded, tokens);
    if (s <= 0) return null;
    sum += s;
  }
  return sum / words.length;
}

/** Own-language title matches rank above description/brand/other-language matches, mirroring search_products. */
export function scoreFuzzyCandidate(words: string[], ownTitle: string, haystack: string): number | null {
  const hayScore = matchAllScore(words, haystack);
  if (hayScore === null) return null;
  const titleScore = matchAllScore(words, ownTitle);
  return titleScore !== null ? 2 + titleScore : 1 + hayScore;
}

/** Returns top `limit` fuzzy-matched products, ordered by score desc, title asc, id asc. */
export function rankFuzzyProducts<T>(
  items: T[],
  query: string,
  getFields: (item: T) => { id: string; title: string; haystack: string },
  limit: number,
): T[] {
  const words = extractFuzzyWords(query);
  if (!words.length || limit <= 0) return [];
  const scored: Array<{ item: T; score: number; title: string; id: string }> = [];
  for (const item of items) {
    const fields = getFields(item);
    const score = scoreFuzzyCandidate(words, fields.title, fields.haystack);
    if (score !== null) scored.push({ item, score, title: fields.title, id: fields.id });
  }
  scored.sort((a, b) => (b.score - a.score) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  return scored.slice(0, limit).map((s) => s.item);
}

/** Returns top `limit` fuzzy-matched categories, ordered by score desc, title asc. */
export function rankFuzzyCategories<T>(
  items: T[],
  query: string,
  getTitle: (item: T) => string,
  limit: number,
): T[] {
  const words = extractFuzzyWords(query);
  if (!words.length || limit <= 0) return [];
  const scored: Array<{ item: T; score: number; title: string }> = [];
  for (const item of items) {
    const title = getTitle(item);
    const score = matchAllScore(words, title);
    if (score !== null) scored.push({ item, score, title });
  }
  scored.sort((a, b) => (b.score - a.score) || a.title.localeCompare(b.title));
  return scored.slice(0, limit).map((s) => s.item);
}
