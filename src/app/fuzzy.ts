// Fuzzy matching for the command palette: the letters of the query must appear in order, and matches that
// start words, run together or start the text score higher, so "nwchr" finds "New Character…" and "sp" puts
// "Sprite Sheet" before "Snap to Pixel". Scores the best alignment (dynamic programming), not the first one.

const NEG = -1e9;
const MATCH = 1;
const START = 8; // first letter of the text
const WORD = 6; // first letter of a word
const CAMEL = 4; // an upper-case letter after a lower-case one
const RUN = 5; // the letter right after the last match
const GAP_LEAD = -0.05; // per letter skipped before the first match
const GAP = -0.3; // per letter skipped between matches
const GAP_TAIL = -0.01; // per letter after the last match

const SEPARATORS = ' ›>-_/.:(),&+';

function bonuses(text: string): number[] {
  const out = new Array<number>(text.length);
  for (let j = 0; j < text.length; j++) {
    const c = text[j];
    const prev = j > 0 ? text[j - 1] : '';
    if (j === 0) out[j] = START;
    else if (SEPARATORS.includes(prev) && !SEPARATORS.includes(c)) out[j] = WORD;
    else if (prev >= 'a' && prev <= 'z' && c >= 'A' && c <= 'Z') out[j] = CAMEL;
    else if (/[0-9]/.test(c) && !/[0-9]/.test(prev)) out[j] = WORD / 2;
    else out[j] = 0;
  }
  return out;
}

export interface FuzzyMatch {
  score: number;
  /** Indexes in the text of the matched letters, for highlighting. */
  positions: number[];
}

/** Matches a query against a text, or null when its letters are not all there in order. Spaces in the query are ignored. */
export function fuzzyMatch(query: string, text: string): FuzzyMatch | null {
  const q = query.replace(/\s+/g, '').toLowerCase();
  if (!q) return { score: 0, positions: [] };
  const t = text.toLowerCase();
  const m = q.length;
  const n = t.length;
  if (m > n) return null;
  // quick check that it is a subsequence at all
  for (let i = 0, j = 0; i < m; i++, j++) {
    while (j < n && t[j] !== q[i]) j++;
    if (j >= n) return null;
  }
  const bonus = bonuses(text);
  // D[i][j]: best score with query letter i matched at text letter j, the one before matched at j-1
  // M[i][j]: best score with query letters 0..i matched somewhere in text letters 0..j
  const D: Float64Array[] = [];
  const M: Float64Array[] = [];
  for (let i = 0; i < m; i++) {
    const d = new Float64Array(n).fill(NEG);
    const mm = new Float64Array(n).fill(NEG);
    const gap = i === m - 1 ? GAP_TAIL : GAP;
    let best = NEG;
    for (let j = 0; j < n; j++) {
      if (q[i] === t[j]) {
        let s = NEG;
        if (i === 0) s = j * GAP_LEAD + MATCH + bonus[j];
        else if (j > 0) s = Math.max(M[i - 1][j - 1] + MATCH + bonus[j], D[i - 1][j - 1] + MATCH + RUN + Math.max(0, bonus[j] - RUN));
        d[j] = s;
        best = Math.max(s, best + gap);
      } else best = best + gap;
      mm[j] = best;
    }
    D.push(d);
    M.push(mm);
  }
  const score = M[m - 1][n - 1];
  if (score <= NEG / 2) return null;
  // walk back to find which letters made the best score
  const positions = new Array<number>(m);
  let onRun = false;
  for (let i = m - 1, j = n - 1; i >= 0; i--) {
    for (; j >= 0; j--) {
      // take j if a match here explains the best score so far (or continues a run we committed to)
      if (D[i][j] > NEG / 2 && (onRun || D[i][j] === M[i][j])) {
        const viaRun = i > 0 && j > 0 && D[i - 1][j - 1] > NEG / 2 && D[i][j] === D[i - 1][j - 1] + MATCH + RUN + Math.max(0, bonus[j] - RUN);
        positions[i] = j;
        onRun = viaRun;
        j--;
        break;
      }
      onRun = false;
    }
  }
  return { score, positions };
}

/** The fuzzy score alone, or null. */
export function fuzzyScore(query: string, text: string): number | null {
  return fuzzyMatch(query, text)?.score ?? null;
}

/**
 * Items whose text matches, best first; ties keep their original order. An empty query keeps every item
 * in order. `text` may return several strings (a label, its menu, other words): the best one counts, and
 * matches in the first are preferred.
 */
export function fuzzyFilter<T>(items: T[], query: string, text: (item: T) => string | string[], limit = Infinity): { item: T; match: FuzzyMatch; field: number }[] {
  const out: { item: T; match: FuzzyMatch; field: number; order: number }[] = [];
  items.forEach((item, order) => {
    const texts = text(item);
    const list = Array.isArray(texts) ? texts : [texts];
    let best: FuzzyMatch | null = null;
    let field = 0;
    list.forEach((s, k) => {
      const mt = fuzzyMatch(query, s);
      if (!mt) return;
      const sc = mt.score - k * 2; // a match in the label beats the same match in its menu
      if (!best || sc > best.score) {
        best = { score: sc, positions: mt.positions };
        field = k;
      }
    });
    if (best) out.push({ item, match: best, field, order });
  });
  if (query.trim()) {
    out.sort((a, b) => b.match.score - a.match.score || a.order - b.order);
  }
  return out.slice(0, limit).map(({ item, match, field }) => ({ item, match, field }));
}
