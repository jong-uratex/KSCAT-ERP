export type ServerSearchMatchReason = 'exact' | 'prefix' | 'typo' | 'phonetic' | 'fuzzy' | 'ref';

export interface ServerSearchResult {
  uid: string;
  id: number;
  ref: string;
  title: string;
  subtitle: string;
  category: string;
  moduleKey: string;
  subTab?: string;
  status?: string;
  amount?: number | null;
}

export interface ServerSearchEntity extends ServerSearchResult {
  aliases?: string[];
}

export interface ServerSearchSuggestion {
  uid: string;
  suggestedQuery: string;
  matchedTerm: string;
  matchReason: ServerSearchMatchReason;
  score: number;
  entity: ServerSearchResult;
}

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeCompact(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function tokenize(input: string): string[] {
  const norm = normalizeText(input);
  return norm ? norm.split(/\s+/).filter(Boolean) : [];
}

function phoneticCode(word: string): string {
  const clean = normalizeCompact(word);
  if (clean.length < 3) return clean;
  const code = clean
    .replace(/^kn/, 'n')
    .replace(/^wr/, 'r')
    .replace(/^ps/, 's')
    .replace(/ph/g, 'f')
    .replace(/tion/g, 'shn')
    .replace(/sion/g, 'shn')
    .replace(/qu/g, 'kw')
    .replace(/[ckq]/g, 'k')
    .replace(/z/g, 's')
    .replace(/v/g, 'f')
    .replace(/x/g, 'ks')
    .replace(/(.)\1+/g, '$1');

  const first = code[0] || '';
  const tail = code.slice(1).replace(/[aeiouyhw]/g, '');
  return (first + tail).slice(0, 8);
}

function damerauLevenshtein(a: string, b: string): number {
  const la = a.length;
  const lb = b.length;
  if (la === 0) return lb;
  if (lb === 0) return la;
  if (a === b) return 0;

  const dp: number[][] = Array.from({ length: la + 1 }, () => new Array<number>(lb + 1).fill(0));
  for (let i = 0; i <= la; i++) dp[i][0] = i;
  for (let j = 0; j <= lb; j++) dp[0][j] = j;

  for (let i = 1; i <= la; i++) {
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[la][lb];
}

function bigramDice(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return 0;
  const bigramsA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) ?? 0) + 1);
  }
  let matches = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const count = bigramsA.get(bg) ?? 0;
    if (count > 0) {
      matches++;
      bigramsA.set(bg, count - 1);
    }
  }
  return (2 * matches) / (a.length - 1 + (b.length - 1));
}

function isOrderedSubsequence(needle: string, haystack: string): boolean {
  if (needle.length < 2 || needle.length > haystack.length) return false;
  let ni = 0;
  for (let hi = 0; hi < haystack.length && ni < needle.length; hi++) {
    if (haystack[hi] === needle[ni]) ni++;
  }
  return ni === needle.length;
}

function scoreCandidate(
  queryNorm: string,
  queryCompact: string,
  queryTokens: string[],
  candidateRaw: string,
  isPrimaryTitle: boolean,
  isRefField: boolean
): { score: number; reason: ServerSearchMatchReason; matchedTerm: string } | null {
  const candNorm = normalizeText(candidateRaw);
  const candCompact = normalizeCompact(candidateRaw);
  if (!candNorm || !candCompact) return null;

  const titleBoost = isPrimaryTitle ? 6 : 0;

  if (candNorm === queryNorm || (queryCompact.length >= 2 && candCompact === queryCompact)) {
    return {
      score: 98 + (isPrimaryTitle ? 2 : 0),
      reason: isRefField ? 'ref' : 'exact',
      matchedTerm: candidateRaw,
    };
  }

  if (candNorm.startsWith(queryNorm)) {
    return {
      score: Math.min(97, 88 + titleBoost),
      reason: isRefField ? 'ref' : 'prefix',
      matchedTerm: candidateRaw,
    };
  }
  if (isRefField && queryCompact.length >= 2 && candCompact.startsWith(queryCompact)) {
    return { score: 91, reason: 'ref', matchedTerm: candidateRaw };
  }
  if (queryNorm.length >= 2 && candNorm.includes(queryNorm)) {
    return {
      score: Math.min(93, 82 + titleBoost),
      reason: isRefField ? 'ref' : 'prefix',
      matchedTerm: candidateRaw,
    };
  }

  const candTokens = tokenize(candidateRaw);
  let bestTokenScore = 0;
  let bestReason: ServerSearchMatchReason = 'fuzzy';
  let matchedWordCount = 0;

  for (const qt of queryTokens) {
    if (qt.length < 2) continue;
    let qtBest = 0;
    let qtReason: ServerSearchMatchReason = 'fuzzy';
    const qtPhonetic = phoneticCode(qt);

    for (const ct of candTokens) {
      if (ct === qt) {
        qtBest = Math.max(qtBest, 92);
        qtReason = 'exact';
        break;
      }
      if (ct.startsWith(qt)) {
        const prefixScore = 84 + Math.min(8, Math.round((qt.length / ct.length) * 8));
        if (prefixScore > qtBest) {
          qtBest = prefixScore;
          qtReason = 'prefix';
        }
        continue;
      }

      const maxLen = Math.max(qt.length, ct.length);
      const maxAllowedDist = maxLen >= 9 ? 3 : maxLen >= 5 ? 2 : 1;
      if (Math.abs(qt.length - ct.length) <= maxAllowedDist) {
        const dist = damerauLevenshtein(qt, ct);
        if (dist <= maxAllowedDist) {
          const similarity = 1 - dist / maxLen;
          const typoScore = Math.round(62 + similarity * 26);
          if (typoScore > qtBest) {
            qtBest = typoScore;
            qtReason = 'typo';
          }
        }
      }

      if (qt.length >= 3 && ct.length > qt.length) {
        const ctHead = ct.slice(0, Math.min(ct.length, qt.length + 1));
        if (damerauLevenshtein(qt, ctHead) <= 1 && 76 > qtBest) {
          qtBest = 76;
          qtReason = 'typo';
        }
      }

      if (qtPhonetic.length >= 3 && phoneticCode(ct) === qtPhonetic && 74 > qtBest) {
        qtBest = 74;
        qtReason = 'phonetic';
      }

      if (qt.length >= 4 && ct.length >= 4) {
        const dice = bigramDice(qt, ct);
        if (dice >= 0.56) {
          const diceScore = Math.round(55 + dice * 24);
          if (diceScore > qtBest) {
            qtBest = diceScore;
            qtReason = 'fuzzy';
          }
        }
      }
    }

    if (qtBest > 0) {
      matchedWordCount++;
      bestTokenScore += qtBest;
      if (qtReason === 'typo' || qtReason === 'phonetic' || qtReason === 'prefix') {
        bestReason = qtReason;
      }
    }
  }

  if (matchedWordCount > 0) {
    const coverageRatio = matchedWordCount / Math.max(1, queryTokens.filter((t) => t.length >= 2).length);
    const avgTokenScore = bestTokenScore / matchedWordCount;
    const combined = Math.round(avgTokenScore * (0.65 + 0.35 * coverageRatio) + (isPrimaryTitle ? 4 : 0));
    if (combined >= 58) {
      return { score: Math.min(96, combined), reason: bestReason, matchedTerm: candidateRaw };
    }
  }

  if (queryCompact.length >= 3) {
    const maxAllowed = queryCompact.length >= 9 ? 3 : queryCompact.length >= 5 ? 2 : 1;
    if (Math.abs(queryCompact.length - candCompact.length) <= maxAllowed) {
      const dist = damerauLevenshtein(queryCompact, candCompact);
      if (dist <= maxAllowed) {
        const sim = 1 - dist / Math.max(queryCompact.length, candCompact.length);
        return {
          score: Math.round(64 + sim * 28 + titleBoost),
          reason: isRefField ? 'ref' : 'typo',
          matchedTerm: candidateRaw,
        };
      }
    }

    const diceFull = bigramDice(queryCompact, candCompact);
    if (diceFull >= 0.48) {
      return { score: Math.round(52 + diceFull * 28 + titleBoost), reason: 'fuzzy', matchedTerm: candidateRaw };
    }

    if (queryCompact.length >= 3 && queryCompact.length <= 7 && isOrderedSubsequence(queryCompact, candCompact)) {
      const density = queryCompact.length / Math.max(queryCompact.length, candCompact.length);
      if (density >= 0.25) {
        return { score: Math.round(54 + density * 24 + titleBoost), reason: 'fuzzy', matchedTerm: candidateRaw };
      }
    }
  }

  return null;
}

export function rankServerSearchSuggestions(
  rawQuery: string,
  entities: ServerSearchEntity[],
  excludeUids: Set<string>,
  maxSuggestions = 6
): { suggestions: ServerSearchSuggestion[]; didYouMean: ServerSearchSuggestion | null } {
  const trimmed = rawQuery.trim();
  const queryNorm = normalizeText(trimmed);
  const queryCompact = normalizeCompact(trimmed);
  if (!trimmed || (!queryNorm && !queryCompact)) {
    return { suggestions: [], didYouMean: null };
  }

  const queryTokens = tokenize(trimmed);
  const scoredList: ServerSearchSuggestion[] = [];

  for (const entity of entities) {
    if (excludeUids.has(entity.uid)) continue;

    const candidates: Array<{ text: string; isTitle: boolean; isRef: boolean }> = [
      { text: entity.title, isTitle: true, isRef: false },
      { text: entity.ref, isTitle: false, isRef: true },
    ];
    if (entity.aliases) {
      for (const alias of entity.aliases) {
        if (alias && alias !== entity.title && alias !== entity.ref) {
          candidates.push({ text: alias, isTitle: false, isRef: false });
        }
      }
    }

    let best: { score: number; reason: ServerSearchMatchReason; matchedTerm: string } | null = null;
    for (const cand of candidates) {
      const scored = scoreCandidate(queryNorm, queryCompact, queryTokens, cand.text, cand.isTitle, cand.isRef);
      if (scored && (!best || scored.score > best.score)) {
        best = scored;
      }
    }

    if (!best) continue;

    const cleanEntity: ServerSearchResult = {
      uid: entity.uid,
      id: entity.id,
      ref: entity.ref,
      title: entity.title,
      subtitle: entity.subtitle,
      category: entity.category,
      moduleKey: entity.moduleKey,
      subTab: entity.subTab,
      status: entity.status,
      amount: entity.amount,
    };

    scoredList.push({
      uid: entity.uid,
      suggestedQuery: entity.title,
      matchedTerm: best.matchedTerm,
      matchReason: best.reason,
      score: best.score,
      entity: cleanEntity,
    });
  }

  scoredList.sort((a, b) => b.score - a.score || b.entity.id - a.entity.id);

  const seen = new Set<string>();
  const suggestions: ServerSearchSuggestion[] = [];
  for (const s of scoredList) {
    if (seen.has(s.uid)) continue;
    seen.add(s.uid);
    suggestions.push(s);
    if (suggestions.length >= maxSuggestions) break;
  }

  const didYouMean =
    suggestions.find(
      (s) =>
        s.matchReason === 'typo' ||
        s.matchReason === 'phonetic' ||
        s.matchReason === 'fuzzy' ||
        (s.matchReason === 'prefix' && normalizeText(s.suggestedQuery) !== queryNorm)
    ) ??
    suggestions[0] ??
    null;

  return { suggestions, didYouMean };
}
