import { Work } from '../types/platform';

export interface ScoredWorkMatch {
  work: Work;
  score: number;
  isExact: boolean;
}

export interface WorkSearchResult {
  matches: ScoredWorkMatch[];
  hasExactMatches: boolean;
  isFuzzyFallback: boolean;
  bestSuggestionTitle: string | null;
}

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function damerauLevenshtein(a: string, b: string): number {
  const lenA = a.length;
  const lenB = b.length;
  if (lenA === 0) return lenB;
  if (lenB === 0) return lenA;

  const dp: number[][] = Array.from({ length: lenA + 1 }, () => new Array<number>(lenB + 1).fill(0));
  for (let i = 0; i <= lenA; i += 1) dp[i][0] = i;
  for (let j = 0; j <= lenB; j += 1) dp[0][j] = j;

  for (let i = 1; i <= lenA; i += 1) {
    for (let j = 1; j <= lenB; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1, // deletion
        dp[i][j - 1] + 1, // insertion
        dp[i - 1][j - 1] + cost, // substitution
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1); // adjacent transposition
      }
      dp[i][j] = val;
    }
  }
  return dp[lenA][lenB];
}

function maxAllowedDistance(wordLen: number): number {
  if (wordLen <= 2) return 0;
  if (wordLen <= 4) return 1;
  if (wordLen <= 8) return 2;
  return 3;
}

function scoreWordAgainstWord(queryWord: string, targetWord: string): { score: number; exact: boolean } {
  if (!queryWord || !targetWord) return { score: 0, exact: false };
  if (targetWord === queryWord) return { score: 1, exact: true };
  if (targetWord.startsWith(queryWord)) return { score: 0.95, exact: true };
  if (queryWord.length >= 3 && targetWord.includes(queryWord)) return { score: 0.85, exact: true };

  // Also check if a user typed slightly extra letters after a word stem
  if (targetWord.length >= 4 && queryWord.startsWith(targetWord)) {
    const extra = queryWord.length - targetWord.length;
    if (extra <= maxAllowedDistance(targetWord.length)) {
      return { score: Math.max(0.6, 0.9 - extra * 0.12), exact: false };
    }
  }

  const maxLen = Math.max(queryWord.length, targetWord.length);
  const allowed = maxAllowedDistance(maxLen);
  if (allowed === 0) return { score: 0, exact: false };

  // Fast length-difference prune
  if (Math.abs(queryWord.length - targetWord.length) > allowed) {
    return { score: 0, exact: false };
  }

  const dist = damerauLevenshtein(queryWord, targetWord);
  if (dist > allowed) return { score: 0, exact: false };

  const similarity = 1 - dist / maxLen;
  return similarity >= 0.5 ? { score: similarity * 0.88, exact: false } : { score: 0, exact: false };
}

function scoreFieldTokens(
  queryTokens: string[],
  fieldText: string,
  weight: number,
  allowFuzzy: boolean,
): { score: number; exactHit: boolean } {
  const normalizedField = normalizeSearchText(fieldText);
  if (!normalizedField) return { score: 0, exactHit: false };

  const fieldTokens = normalizedField.split(' ');
  let total = 0;
  let allExact = true;
  let matchedCount = 0;

  for (const qToken of queryTokens) {
    let bestScore = 0;
    let bestExact = false;

    for (const fToken of fieldTokens) {
      const res = scoreWordAgainstWord(qToken, fToken);
      if (!allowFuzzy && !res.exact) continue;
      if (res.score > bestScore) {
        bestScore = res.score;
        bestExact = res.exact;
      }
      if (bestScore === 1) break;
    }

    if (bestScore > 0) {
      matchedCount += 1;
      total += bestScore;
      if (!bestExact) allExact = false;
    } else {
      allExact = false;
    }
  }

  if (matchedCount === 0) return { score: 0, exactHit: false };

  const coverage = matchedCount / queryTokens.length;
  const avg = total / queryTokens.length;
  return {
    score: avg * (0.45 + 0.55 * coverage) * weight,
    exactHit: allExact && matchedCount === queryTokens.length,
  };
}

function scoreWorkAgainstQuery(work: Work, normQuery: string, queryTokens: string[]): ScoredWorkMatch {
  const normTitle = normalizeSearchText(work.title);
  const normAuthor = normalizeSearchText(work.authorName || '');
  const normGenres = normalizeSearchText((work.genres || []).join(' '));
  const normFormat = normalizeSearchText(work.format || '');
  const normSynopsis = normalizeSearchText(work.synopsis || '');

  // Full phrase exact / prefix / substring checks
  let phraseScore = 0;
  let isExact = false;

  if (normTitle === normQuery) {
    phraseScore = 1.5;
    isExact = true;
  } else if (normTitle.startsWith(normQuery)) {
    phraseScore = 1.32;
    isExact = true;
  } else if (normQuery.length >= 2 && normTitle.includes(normQuery)) {
    phraseScore = 1.18;
    isExact = true;
  } else if (normQuery.length >= 2 && normAuthor.includes(normQuery)) {
    phraseScore = 1.02;
    isExact = true;
  } else if (normQuery.length >= 2 && normGenres.includes(normQuery)) {
    phraseScore = 0.94;
    isExact = true;
  } else if (normQuery.length >= 2 && normFormat.includes(normQuery)) {
    phraseScore = 0.9;
    isExact = true;
  } else if (normQuery.length >= 3 && normSynopsis.includes(normQuery)) {
    phraseScore = 0.65;
    isExact = true;
  }

  // Whole-title fuzzy similarity (catches missing spaces or typos across the whole title)
  let wholeTitleFuzzy = 0;
  if (normTitle && normQuery.length >= 3) {
    const maxLen = Math.max(normTitle.length, normQuery.length);
    const allowed = Math.max(2, Math.floor(maxLen * 0.42));
    if (Math.abs(normTitle.length - normQuery.length) <= allowed) {
      const dist = damerauLevenshtein(normQuery, normTitle);
      if (dist <= allowed) {
        const sim = 1 - dist / maxLen;
        if (sim >= 0.48) wholeTitleFuzzy = sim * 0.96;
      }
    }
    // Also compare compact no-space strings (e.g. "eclipsedeferro" -> "eclipse de ferro")
    const compactQ = normQuery.replace(/\s+/g, '');
    const compactT = normTitle.replace(/\s+/g, '');
    if (compactQ.length >= 4 && compactT.includes(compactQ)) {
      wholeTitleFuzzy = Math.max(wholeTitleFuzzy, 1.08);
    } else if (compactQ.length >= 4 && compactT.length >= 4) {
      const maxC = Math.max(compactQ.length, compactT.length);
      const distC = damerauLevenshtein(compactQ, compactT);
      const simC = 1 - distC / maxC;
      if (simC >= 0.52) wholeTitleFuzzy = Math.max(wholeTitleFuzzy, simC * 0.95);
    }
  }

  const titleRes = scoreFieldTokens(queryTokens, normTitle, 1.05, true);
  const authorRes = scoreFieldTokens(queryTokens, normAuthor, 0.85, true);
  const genreRes = scoreFieldTokens(queryTokens, normGenres, 0.8, true);
  const formatRes = scoreFieldTokens(queryTokens, normFormat, 0.72, true);
  const synopsisRes = scoreFieldTokens(queryTokens, normSynopsis, 0.45, false);

  if (titleRes.exactHit || authorRes.exactHit || genreRes.exactHit || formatRes.exactHit || synopsisRes.exactHit) {
    isExact = true;
  }

  const bestScore = Math.max(
    phraseScore,
    wholeTitleFuzzy,
    titleRes.score,
    authorRes.score,
    genreRes.score,
    formatRes.score,
    synopsisRes.score,
  );

  return { work, score: bestScore, isExact };
}

export function searchWorks(works: Work[], rawQuery: string): WorkSearchResult {
  const normQuery = normalizeSearchText(rawQuery);
  if (!normQuery) {
    return {
      matches: works.map((work) => ({ work, score: 1, isExact: true })),
      hasExactMatches: true,
      isFuzzyFallback: false,
      bestSuggestionTitle: null,
    };
  }

  const queryTokens = normQuery.split(' ').filter(Boolean);
  const scored = works
    .map((work) => scoreWorkAgainstQuery(work, normQuery, queryTokens))
    .filter((entry) => entry.score >= 0.34)
    .sort((a, b) => {
      if (a.isExact !== b.isExact) return a.isExact ? -1 : 1;
      if (Math.abs(b.score - a.score) > 0.001) return b.score - a.score;
      return (b.work.viewsCount || 0) - (a.work.viewsCount || 0);
    });

  const exactMatches = scored.filter((item) => item.isExact);
  if (exactMatches.length > 0) {
    return {
      matches: exactMatches,
      hasExactMatches: true,
      isFuzzyFallback: false,
      bestSuggestionTitle: null,
    };
  }

  // Fallback to closest approximate matches when user made typos
  const fuzzyMatches = scored.slice(0, 12);
  return {
    matches: fuzzyMatches,
    hasExactMatches: false,
    isFuzzyFallback: fuzzyMatches.length > 0,
    bestSuggestionTitle: fuzzyMatches.length > 0 ? fuzzyMatches[0].work.title : null,
  };
}
