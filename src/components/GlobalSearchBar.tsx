import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Boxes,
  Building2,
  CornerDownLeft,
  Factory,
  FolderKanban,
  Landmark,
  LifeBuoy,
  Search,
  ShoppingBag,
  Sparkles,
  UsersRound,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCurrency } from '../lib/format';
import { computeSearchSuggestions } from '../lib/searchSuggestions';
import type {
  GlobalSearchResult,
  SearchIndexEntity,
  SearchMatchReason,
  SearchSuggestion,
} from '../types/erp';

interface GlobalSearchBarProps {
  onSelectResult: (result: GlobalSearchResult) => void;
}

const CATEGORY_ICONS: Record<string, typeof Search> = {
  crm: Building2,
  inventory: Boxes,
  commerce: ShoppingBag,
  billing: Landmark,
  projects: FolderKanban,
  support: LifeBuoy,
  hr: UsersRound,
  manufacturing: Factory,
};

const MATCH_REASON_LABELS: Record<SearchMatchReason, string> = {
  exact: 'Exact match',
  prefix: 'Name match',
  typo: 'Spelling match',
  phonetic: 'Sounds like',
  fuzzy: 'Similar entity',
  ref: 'Ref match',
};

type NavigableEntry =
  | { kind: 'result'; item: GlobalSearchResult }
  | { kind: 'suggestion'; suggestion: SearchSuggestion };

export function GlobalSearchBar({ onSelectResult }: GlobalSearchBarProps) {
  const [query, setQuery] = useState('');
  const [entityIndex, setEntityIndex] = useState<SearchIndexEntity[]>([]);
  const [serverResults, setServerResults] = useState<GlobalSearchResult[]>([]);
  const [serverSuggestions, setServerSuggestions] = useState<SearchSuggestion[]>([]);
  const [serverDidYouMean, setServerDidYouMean] = useState<SearchSuggestion | null>(null);
  const [serverSyncedQuery, setServerSyncedQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastIndexedAtRef = useRef(0);
  const indexInFlightRef = useRef(false);

  const loadEntityIndex = useCallback(async (force = false) => {
    const now = Date.now();
    if (indexInFlightRef.current) return;
    if (!force && lastIndexedAtRef.current > 0 && now - lastIndexedAtRef.current < 45_000) {
      return;
    }
    indexInFlightRef.current = true;
    try {
      const res = await apiRequest<{ entities: SearchIndexEntity[]; indexedAt: number }>(
        '/api/search/index'
      );
      setEntityIndex(res.entities ?? []);
      lastIndexedAtRef.current = res.indexedAt || Date.now();
    } catch {
      // Fallback gracefully to server-side /api/search suggestions
    } finally {
      indexInFlightRef.current = false;
    }
  }, []);

  // Preload stored entity index once on mount for real-time zero-lag suggestions
  useEffect(() => {
    loadEntityIndex(true);
  }, [loadEntityIndex]);

  // Keyboard shortcut: Ctrl+K / Cmd+K focuses global search
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Click outside to close
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Authoritative debounced server search (also verifies & returns fuzzy suggestions beyond index cache)
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setServerResults([]);
      setServerSuggestions([]);
      setServerDidYouMean(null);
      setServerSyncedQuery('');
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiRequest<{
          results: GlobalSearchResult[];
          suggestions?: SearchSuggestion[];
          didYouMean?: SearchSuggestion | null;
        }>(`/api/search?q=${encodeURIComponent(trimmed)}`);
        if (!cancelled) {
          setServerResults(res.results ?? []);
          setServerSuggestions(res.suggestions ?? []);
          setServerDidYouMean(res.didYouMean ?? null);
          setServerSyncedQuery(trimmed);
          setOpen(true);
        }
      } catch {
        if (!cancelled) {
          setServerResults([]);
          setServerSuggestions([]);
          setServerDidYouMean(null);
          setServerSyncedQuery(trimmed);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const trimmedQuery = query.trim();
  const isServerSynced = trimmedQuery !== '' && serverSyncedQuery === trimmedQuery;

  // Real-time local evaluation as the user types
  const localComputed = useMemo(() => {
    if (!trimmedQuery || entityIndex.length === 0) {
      return { instantResults: [], suggestions: [], didYouMean: null };
    }
    return computeSearchSuggestions(trimmedQuery, entityIndex, {
      maxInstantResults: 6,
      maxSuggestions: 6,
    });
  }, [trimmedQuery, entityIndex]);

  // Combine instant local matches while typing with authoritative server results once synced
  const displayResults: GlobalSearchResult[] = useMemo(() => {
    if (!trimmedQuery) return [];
    if (isServerSynced) return serverResults;
    return localComputed.instantResults;
  }, [trimmedQuery, isServerSynced, serverResults, localComputed.instantResults]);

  // Merge server + client "Did you mean?" suggestions, deduplicated against displayResults
  const { displaySuggestions, topDidYouMean } = useMemo(() => {
    if (!trimmedQuery) {
      return { displaySuggestions: [] as SearchSuggestion[], topDidYouMean: null as SearchSuggestion | null };
    }
    const resultUids = new Set(displayResults.map((r) => r.uid));
    const merged: SearchSuggestion[] = [];
    const seen = new Set<string>();

    const pushCandidate = (s: SearchSuggestion) => {
      if (resultUids.has(s.uid) || seen.has(s.uid)) return;
      seen.add(s.uid);
      merged.push(s);
    };

    if (isServerSynced) {
      for (const s of serverSuggestions) pushCandidate(s);
    }
    for (const s of localComputed.suggestions) pushCandidate(s);

    merged.sort((a, b) => b.score - a.score || b.entity.id - a.entity.id);
    const trimmedSuggestions = merged.slice(0, 5);

    const preferredDidYouMean =
      (isServerSynced && serverDidYouMean && !resultUids.has(serverDidYouMean.uid)
        ? serverDidYouMean
        : null) ??
      (localComputed.didYouMean && !resultUids.has(localComputed.didYouMean.uid)
        ? localComputed.didYouMean
        : null) ??
      trimmedSuggestions[0] ??
      null;

    // Show the top "Did you mean?" banner whenever exact results are empty OR when there's a strong spelling/entity suggestion
    const showDidYouMeanBanner =
      preferredDidYouMean &&
      trimmedQuery.length >= 2 &&
      (displayResults.length === 0 ||
        preferredDidYouMean.matchReason === 'typo' ||
        preferredDidYouMean.matchReason === 'phonetic' ||
        preferredDidYouMean.matchReason === 'fuzzy' ||
        preferredDidYouMean.score >= 76) &&
      preferredDidYouMean.suggestedQuery.toLowerCase() !== trimmedQuery.toLowerCase();

    return {
      displaySuggestions: trimmedSuggestions,
      topDidYouMean: showDidYouMeanBanner ? preferredDidYouMean : null,
    };
  }, [
    trimmedQuery,
    displayResults,
    isServerSynced,
    serverSuggestions,
    serverDidYouMean,
    localComputed.suggestions,
    localComputed.didYouMean,
  ]);

  const navigableEntries: NavigableEntry[] = useMemo(() => {
    return [
      ...displayResults.map((item): NavigableEntry => ({ kind: 'result', item })),
      ...displaySuggestions.map((suggestion): NavigableEntry => ({ kind: 'suggestion', suggestion })),
    ];
  }, [displayResults, displaySuggestions]);

  useEffect(() => {
    setActiveIndex(0);
  }, [trimmedQuery, navigableEntries.length]);

  function handleSelect(item: GlobalSearchResult) {
    setOpen(false);
    setQuery('');
    setServerResults([]);
    setServerSuggestions([]);
    setServerDidYouMean(null);
    setServerSyncedQuery('');
    onSelectResult(item);
  }

  function applySuggestedQuery(nextText: string) {
    setQuery(nextText);
    setOpen(true);
    inputRef.current?.focus();
  }

  const totalMatchesCount = displayResults.length;
  const totalSuggestionsCount = displaySuggestions.length;

  return (
    <div ref={containerRef} className="relative flex-1 max-w-md min-w-[160px]">
      <div className="relative flex items-center">
        <Search
          className="w-4 h-4 text-zinc-400 dark:text-zinc-500 absolute left-3 pointer-events-none"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => {
            loadEntityIndex(false);
            if (query.trim()) setOpen(true);
          }}
          onChange={(e) => {
            const val = e.target.value;
            setQuery(val);
            if (val.trim()) {
              setOpen(true);
            } else {
              setOpen(false);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Tab' && open && topDidYouMean) {
              e.preventDefault();
              applySuggestedQuery(topDidYouMean.suggestedQuery);
              return;
            }
            if (!open || navigableEntries.length === 0) {
              if (e.key === 'Escape') {
                setOpen(false);
                inputRef.current?.blur();
              }
              return;
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActiveIndex((prev) => (prev + 1) % navigableEntries.length);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIndex(
                (prev) => (prev - 1 + navigableEntries.length) % navigableEntries.length
              );
            } else if (e.key === 'Enter') {
              e.preventDefault();
              const chosen = navigableEntries[activeIndex];
              if (chosen) {
                handleSelect(chosen.kind === 'result' ? chosen.item : chosen.suggestion.entity);
              }
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setOpen(false);
            }
          }}
          placeholder="Search customers, products, orders, or #ID..."
          aria-label="Global record search"
          aria-expanded={open}
          role="combobox"
          aria-autocomplete="list"
          className="w-full h-9 pl-9 pr-14 text-xs sm:text-sm rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:bg-white dark:focus:bg-zinc-900 focus:ring-2 focus:ring-orange-600 focus:border-transparent transition-colors"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setServerResults([]);
              setServerSuggestions([]);
              setServerDidYouMean(null);
              setServerSyncedQuery('');
              setOpen(false);
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="absolute right-2.5 p-1 rounded text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : (
          <kbd className="hidden md:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono text-zinc-400 dark:text-zinc-500 border border-zinc-200 dark:border-zinc-700 rounded absolute right-2.5 pointer-events-none">
            Ctrl K
          </kbd>
        )}
      </div>

      {open && trimmedQuery && (
        <div
          role="listbox"
          className="absolute left-0 right-0 mt-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl shadow-xl overflow-hidden z-50 max-h-[72vh] flex flex-col"
        >
          {/* Status Header */}
          <div className="px-3.5 py-2 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
            <span className="truncate">
              {loading && !isServerSynced && totalMatchesCount === 0 && totalSuggestionsCount === 0
                ? 'Searching records...'
                : totalMatchesCount > 0
                  ? `${totalMatchesCount} matching record${totalMatchesCount === 1 ? '' : 's'}${
                      totalSuggestionsCount > 0
                        ? ` · ${totalSuggestionsCount} suggestion${totalSuggestionsCount === 1 ? '' : 's'}`
                        : ''
                    }`
                  : totalSuggestionsCount > 0
                    ? `${totalSuggestionsCount} close entity suggestion${totalSuggestionsCount === 1 ? '' : 's'}`
                    : loading
                      ? 'Searching across modules...'
                      : 'No direct matches'}
            </span>
            <span className="hidden sm:inline font-mono shrink-0">
              {topDidYouMean ? 'Tab Complete · ' : ''}↑↓ · Enter Open
            </span>
          </div>

          {/* Interactive "Did you mean?" Quick Correction & Fast Jump Bar */}
          {topDidYouMean && (
            <div className="px-3.5 py-2.5 bg-orange-50/70 dark:bg-orange-950/30 border-b border-orange-200/70 dark:border-orange-900/50 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 text-xs">
                <Sparkles
                  className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400 shrink-0"
                  aria-hidden="true"
                />
                <span className="text-zinc-600 dark:text-zinc-300 shrink-0">Did you mean</span>
                <button
                  type="button"
                  onClick={() => applySuggestedQuery(topDidYouMean.suggestedQuery)}
                  title="Fill this entity name into search"
                  className="font-semibold text-orange-700 dark:text-orange-300 hover:underline underline-offset-2 truncate text-left"
                >
                  {topDidYouMean.suggestedQuery}
                </button>
                <span className="text-zinc-400 dark:text-zinc-500 shrink-0">?</span>
              </div>
              <button
                type="button"
                onClick={() => handleSelect(topDidYouMean.entity)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-orange-700 hover:bg-orange-800 text-white text-[11px] font-medium shrink-0 transition-colors"
              >
                <span>Open</span>
                <ArrowRight className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
          )}

          <div className="overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {loading && !isServerSynced && navigableEntries.length === 0 ? (
              <div className="py-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Searching across ERP modules...
              </div>
            ) : navigableEntries.length === 0 ? (
              <div className="py-8 px-4 text-center">
                <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                  No records match &ldquo;{trimmedQuery}&rdquo;
                </p>
                <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                  Try searching by customer name, SKU, reference code, email, or numeric ID.
                </p>
              </div>
            ) : (
              <>
                {displayResults.map((item, idx) => {
                  const Icon = CATEGORY_ICONS[item.moduleKey] ?? Search;
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={item.uid}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleSelect(item)}
                      className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition-colors ${
                        isActive
                          ? 'bg-orange-50/80 dark:bg-orange-950/40'
                          : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 mt-0.5 ${
                            isActive
                              ? 'text-orange-600 dark:text-orange-400'
                              : 'text-zinc-400 dark:text-zinc-500'
                          }`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-mono font-medium text-orange-700 dark:text-orange-400 shrink-0">
                              {item.ref}
                            </span>
                            <span className="text-zinc-300 dark:text-zinc-700 shrink-0">·</span>
                            <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                              {item.title}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                            <span>{item.category}</span>
                            {item.subtitle && (
                              <>
                                <span className="mx-1.5">·</span>
                                <span>{item.subtitle}</span>
                              </>
                            )}
                            <span className="mx-1.5">·</span>
                            <span className="font-mono">#{item.id}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        {typeof item.amount === 'number' && (
                          <span className="text-xs font-mono tabular-nums font-medium text-zinc-800 dark:text-zinc-200">
                            {formatCurrency(item.amount)}
                          </span>
                        )}
                        {isActive && (
                          <CornerDownLeft
                            className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    </button>
                  );
                })}

                {displaySuggestions.length > 0 && (
                  <div className="bg-zinc-50/70 dark:bg-zinc-950/50">
                    <div className="px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 border-b border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between">
                      <span>
                        {displayResults.length === 0
                          ? 'Did you mean? — Suggested Entities'
                          : 'Related Stored Entities'}
                      </span>
                      <span className="font-normal normal-case tracking-normal text-zinc-400">
                        Click to navigate directly
                      </span>
                    </div>
                    <div className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                      {displaySuggestions.map((s, sIdx) => {
                        const navIdx = displayResults.length + sIdx;
                        const isActive = navIdx === activeIndex;
                        const item = s.entity;
                        const Icon = CATEGORY_ICONS[item.moduleKey] ?? Search;
                        const reasonText = MATCH_REASON_LABELS[s.matchReason] ?? 'Similar entity';

                        return (
                          <button
                            key={`sug-${s.uid}`}
                            type="button"
                            role="option"
                            aria-selected={isActive}
                            onMouseEnter={() => setActiveIndex(navIdx)}
                            onClick={() => handleSelect(item)}
                            className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition-colors ${
                              isActive
                                ? 'bg-orange-50/80 dark:bg-orange-950/40'
                                : 'hover:bg-white dark:hover:bg-zinc-900/80'
                            }`}
                          >
                            <div className="flex items-start gap-2.5 min-w-0">
                              <Icon
                                className={`w-4 h-4 shrink-0 mt-0.5 ${
                                  isActive
                                    ? 'text-orange-600 dark:text-orange-400'
                                    : 'text-zinc-400 dark:text-zinc-500'
                                }`}
                                aria-hidden="true"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 text-xs">
                                  <span className="font-mono font-medium text-orange-700 dark:text-orange-400 shrink-0">
                                    {item.ref}
                                  </span>
                                  <span className="text-zinc-300 dark:text-zinc-700 shrink-0">·</span>
                                  <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                                    {item.title}
                                  </span>
                                </div>
                                <div className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                                  <span className="text-orange-700 dark:text-orange-400 font-medium">
                                    {reasonText}
                                  </span>
                                  <span className="mx-1.5">·</span>
                                  <span>{item.category}</span>
                                  {item.subtitle && (
                                    <>
                                      <span className="mx-1.5">·</span>
                                      <span>{item.subtitle}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2.5 shrink-0">
                              {typeof item.amount === 'number' && (
                                <span className="text-xs font-mono tabular-nums font-medium text-zinc-800 dark:text-zinc-200">
                                  {formatCurrency(item.amount)}
                                </span>
                              )}
                              {isActive ? (
                                <CornerDownLeft
                                  className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400"
                                  aria-hidden="true"
                                />
                              ) : (
                                <ArrowRight
                                  className="w-3.5 h-3.5 text-zinc-400 dark:text-zinc-500"
                                  aria-hidden="true"
                                />
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
