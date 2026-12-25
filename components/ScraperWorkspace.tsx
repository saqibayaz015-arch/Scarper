'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Check, Globe, Lock, Mail, MapPin, Phone, Share2 } from 'lucide-react';
import {
  buildBatchCsv,
  extractDomainLabel,
  MAX_BATCH_URLS,
  parseUrlInput,
} from '@/lib/batch-utils';
import { buildCsv, downloadTextFile } from '@/lib/client-utils';
import {
  buildLocationWebsiteContactsCsv,
  DEFAULT_LOCATION_CATEGORIES,
  DEFAULT_PLACES_PAGE_SIZE,
  mergeEnrichmentIntoRows,
  normalizeWebsiteKey,
  sanitizeCityInput,
  toBusinessRow,
  type LocationBusinessRow,
  type LocationCategoryId,
  type LocationSearchPartialError,
  type LocationSearchResponse,
} from '@/lib/location-types';
import { SAMPLE_SCRAPE_RESULT } from '@/lib/sample-data';
import type {
  BatchItemResult,
  ScrapeEngineUsed,
  ScrapeOptions,
  ScrapeResult,
} from '@/lib/types';
import { BatchResultsView } from './BatchResultsView';
import { HistoryView } from './HistoryView';
import { LocationResultsView } from './LocationResultsView';
import { MapsQuotaBanner, triggerMapsQuotaBanner } from './MapsQuotaBanner';
import { ResultsDashboard } from './ResultsDashboard';
import { ScraperHeader, type WorkspaceView } from './ScraperHeader';
import { UrlSearchPanel, type ScrapeInputMode } from './UrlSearchPanel';

const HISTORY_STORAGE_KEY = 'linkscope_history_v1';
const MAX_HISTORY_ITEMS = 20;
const EMPTY_HISTORY: ScrapeResult[] = [];

const historyListeners = new Set<() => void>();
let cachedRawHistory: string | null = null;
let cachedParsedHistory: ScrapeResult[] = EMPTY_HISTORY;

function readHistorySnapshot(): ScrapeResult[] {
  if (typeof window === 'undefined') return EMPTY_HISTORY;
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (raw === cachedRawHistory) return cachedParsedHistory;
    cachedRawHistory = raw;
    if (!raw) {
      cachedParsedHistory = EMPTY_HISTORY;
      return EMPTY_HISTORY;
    }
    const parsed = JSON.parse(raw);
    cachedParsedHistory = Array.isArray(parsed)
      ? (parsed.slice(0, MAX_HISTORY_ITEMS) as ScrapeResult[])
      : EMPTY_HISTORY;
    return cachedParsedHistory;
  } catch {
    return EMPTY_HISTORY;
  }
}

function subscribeHistory(callback: () => void): () => void {
  historyListeners.add(callback);
  const onStorage = (e: StorageEvent) => {
    if (e.key === HISTORY_STORAGE_KEY) {
      cachedRawHistory = null;
      callback();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    historyListeners.delete(callback);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

function writeHistoryStorage(next: ScrapeResult[]): void {
  if (typeof window === 'undefined') return;
  try {
    const serialized = JSON.stringify(next);
    window.localStorage.setItem(HISTORY_STORAGE_KEY, serialized);
    cachedRawHistory = serialized;
    cachedParsedHistory = next;
  } catch {
    cachedParsedHistory = next;
  }
  for (const listener of historyListeners) {
    listener();
  }
}

interface ScraperWorkspaceProps {
  mapsApiKey?: string;
}

export function ScraperWorkspace({ mapsApiKey = '' }: ScraperWorkspaceProps) {
  const [activeView, setActiveView] = useState<WorkspaceView>('scraper');
  const [inputMode, setInputMode] = useState<ScrapeInputMode>('single');
  const [urlInput, setUrlInput] = useState('');
  const [batchInput, setBatchInput] = useState('');
  const [cityInput, setCityInput] = useState('');
  const [selectedCategories, setSelectedCategories] = useState<LocationCategoryId[]>(
    () => [...DEFAULT_LOCATION_CATEGORIES]
  );
  const [locationPageSize, setLocationPageSize] = useState<number>(DEFAULT_PLACES_PAGE_SIZE);
  const [autoEnrichLocation, setAutoEnrichLocation] = useState<boolean>(true);
  const [options, setOptions] = useState<ScrapeOptions>({
    crawlSubpages: true,
    maxPages: 4,
    scrapeSocials: true,
    forceRefresh: false,
    renderMode: 'auto',
  });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [activeResult, setActiveResult] = useState<ScrapeResult | null>(null);
  const [batchItems, setBatchItems] = useState<BatchItemResult[]>([]);
  const [batchDurationMs, setBatchDurationMs] = useState(0);
  const [inspectingBatchItem, setInspectingBatchItem] = useState<BatchItemResult | null>(null);

  const [locationQuery, setLocationQuery] = useState<{
    city: string;
    categories: LocationCategoryId[];
    pageSize: number;
  } | null>(null);
  const [locationSearchId, setLocationSearchId] = useState(0);
  const [locationRows, setLocationRows] = useState<LocationBusinessRow[]>([]);
  const [locationPartialErrors, setLocationPartialErrors] = useState<LocationSearchPartialError[]>([]);
  const [locationNextPageToken, setLocationNextPageToken] = useState<string | null>(null);
  const [isLoadingMoreLocation, setIsLoadingMoreLocation] = useState(false);
  const [isEnrichingLocation, setIsEnrichingLocation] = useState(false);
  const [enrichmentCompleted, setEnrichmentCompleted] = useState(0);
  const [enrichmentTotal, setEnrichmentTotal] = useState(0);
  const [inspectingLocationPlaceId, setInspectingLocationPlaceId] = useState<string | null>(null);
  const locationInFlightKeyRef = useRef<string | null>(null);

  const localHistory = useSyncExternalStore(
    subscribeHistory,
    readHistorySnapshot,
    () => EMPTY_HISTORY
  );
  const [dbConfigured, setDbConfigured] = useState(false);
  const [dbHistory, setDbHistory] = useState<ScrapeResult[]>([]);
  const [usageRefreshKey, setUsageRefreshKey] = useState(0);
  const [usage, setUsage] = useState<{
    used: number;
    limit: number;
    remaining: number;
    resetsAt: string;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const history = dbConfigured ? dbHistory : localHistory;

  useEffect(() => {
    let active = true;
    fetch('/api/history')
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { configured?: boolean; items?: ScrapeResult[] } | null) => {
        if (!active || !payload) return;
        if (payload.configured) {
          setDbConfigured(true);
          if (Array.isArray(payload.items)) {
            setDbHistory(payload.items);
          }
        }
      })
      .catch(() => {
        // Fallback to localStorage seamlessly
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const refreshUsage = async () => {
      try {
        const response = await fetch('/api/usage', { cache: 'no-store' });
        if (!response.ok) return;
        const payload = (await response.json()) as {
          usage?: { used: number; limit: number; remaining: number; resetsAt: string };
        };
        if (active && payload.usage) setUsage(payload.usage);
      } catch {
        // Usage display is informational; API enforcement remains server-side.
      }
    };
    void refreshUsage();
    return () => {
      active = false;
    };
  }, [usageRefreshKey]);

  const persistHistory = (next: ScrapeResult[]) => {
    writeHistoryStorage(next);
  };

  const upsertHistory = (items: ScrapeResult[]) => {
    if (items.length === 0) return;
    if (dbConfigured) {
      setDbHistory((prev) => {
        let current = [...prev];
        for (const report of items) {
          if (report.isSample) continue;
          current = [report, ...current.filter((h) => h.id !== report.id)];
        }
        return current.slice(0, MAX_HISTORY_ITEMS);
      });
      return;
    }
    let current = [...readHistorySnapshot()];
    for (const report of items) {
      current = [
        report,
        ...current.filter((h) => h.targetUrl !== report.targetUrl || h.isSample),
      ];
    }
    persistHistory(current.slice(0, MAX_HISTORY_ITEMS));
  };

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((current) => (current === message ? null : current));
    }, 2400);
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`Copied ${label.length > 36 ? `${label.slice(0, 36)}…` : label}`);
    } catch {
      showToast('Clipboard permission blocked in this browser.');
    }
  };

  const clearLocationResults = () => {
    setLocationQuery(null);
    setLocationRows([]);
    setLocationPartialErrors([]);
    setLocationNextPageToken(null);
    setInspectingLocationPlaceId(null);
  };

  const handleLoadSample = () => {
    setError(null);
    setInputMode('single');
    setBatchItems([]);
    setInspectingBatchItem(null);
    clearLocationResults();
    setActiveResult(SAMPLE_SCRAPE_RESULT);
    setUrlInput(SAMPLE_SCRAPE_RESULT.targetUrl);
    setActiveView('scraper');
    upsertHistory([SAMPLE_SCRAPE_RESULT]);
    showToast('Sample report loaded');
  };

  const runSingleScrape = async (trimmedUrl: string) => {
    setError(null);
    setIsLoading(true);
    setBatchItems([]);
    setInspectingBatchItem(null);
    clearLocationResults();
    setActiveView('scraper');

    try {
      const response = await fetch('/api/scrape', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: trimmedUrl,
          crawlSubpages: options.crawlSubpages,
          maxPages: options.maxPages,
          scrapeSocials: options.scrapeSocials,
          forceRefresh: Boolean(options.forceRefresh),
          renderMode: options.renderMode ?? 'auto',
        }),
      });

      const payload = (await response.json()) as ScrapeResult & { error?: string };

      if (!response.ok) {
        setError(payload.error || 'Unable to scrape that website. Please check the URL and try again.');
        return;
      }

      setActiveResult(payload);
      upsertHistory([payload]);
      showToast(
        payload.cached
          ? `Loaded ${payload.domain} from cache`
          : `Finished scanning ${payload.domain}`
      );
    } catch {
      setError('Network error while contacting the scraper API. Please try again.');
    } finally {
      setIsLoading(false);
      setUsageRefreshKey((current) => current + 1);
    }
  };

  const runBatchScrape = async (urls: string[]) => {
    setError(null);
    setIsLoading(true);
    setActiveResult(null);
    setInspectingBatchItem(null);
    clearLocationResults();
    setBatchDurationMs(0);
    setActiveView('scraper');

    const initialItems: BatchItemResult[] = urls.map((url, index) => ({
      index,
      url,
      domain: extractDomainLabel(url),
      status: 'queued',
    }));
    setBatchItems(initialItems);

    try {
      const response = await fetch('/api/scrape/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          urls,
          crawlSubpages: options.crawlSubpages,
          maxPages: options.maxPages,
          scrapeSocials: options.scrapeSocials,
          forceRefresh: Boolean(options.forceRefresh),
          renderMode: options.renderMode ?? 'auto',
        }),
      });

      if (!response.ok) {
        const errPayload = (await response.json().catch(() => ({}))) as { error?: string };
        setError(errPayload.error || 'Batch scrape failed. Please check your URLs and try again.');
        setBatchItems([]);
        return;
      }

      const reader = response.body?.getReader();
      if (!reader) {
        setError('Streaming response unavailable in this browser.');
        return;
      }

      const decoder = new TextDecoder();
      let buffer = '';
      const finishedReports: ScrapeResult[] = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const event = JSON.parse(trimmed) as {
              type: 'start' | 'progress' | 'item' | 'done';
              index?: number;
              url?: string;
              domain?: string;
              status?: 'scanning' | 'done' | 'error';
              cached?: boolean;
              engineUsed?: ScrapeEngineUsed;
              durationMs?: number;
              result?: ScrapeResult;
              error?: string;
              totalDurationMs?: number;
            };

            if (event.type === 'progress' && typeof event.index === 'number') {
              setBatchItems((prev) =>
                prev.map((item) =>
                  item.index === event.index ? { ...item, status: 'scanning' } : item
                )
              );
            } else if (event.type === 'item' && typeof event.index === 'number') {
              setBatchItems((prev) =>
                prev.map((item) =>
                  item.index === event.index
                    ? {
                        ...item,
                        domain: event.domain ?? item.domain,
                        status: event.status === 'done' ? 'done' : 'error',
                        cached: event.cached,
                        engineUsed: event.engineUsed,
                        durationMs: event.durationMs,
                        result: event.result,
                        error: event.error,
                      }
                    : item
                )
              );
              if (event.result) {
                finishedReports.push(event.result);
              }
            } else if (event.type === 'done' && typeof event.totalDurationMs === 'number') {
              setBatchDurationMs(event.totalDurationMs);
            }
          } catch {
            // Skip malformed chunk line
          }
        }
      }

      if (finishedReports.length > 0) {
        upsertHistory(finishedReports);
      }
      showToast(`Finished scanning ${urls.length} websites`);
    } catch {
      setError('Network error while streaming batch results. Please try again.');
    } finally {
      setIsLoading(false);
      setUsageRefreshKey((current) => current + 1);
    }
  };

  const runLocationEnrichment = async (rawUrls: string[]) => {
    const parsed = parseUrlInput(rawUrls.join('\n'), MAX_BATCH_URLS);
    if (parsed.urls.length === 0) return;

    const websiteKeys = parsed.urls.map((u) => normalizeWebsiteKey(u));
    setIsEnrichingLocation(true);
    setEnrichmentTotal(parsed.urls.length);
    setEnrichmentCompleted(0);
    setLocationRows((prev) => {
      let next = prev;
      for (const key of websiteKeys) {
        next = mergeEnrichmentIntoRows(next, key, { status: 'queued' });
      }
      return next;
    });

    try {
      const response = await fetch('/api/scrape/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          urls: parsed.urls,
          crawlSubpages: true,
          maxPages: Math.min(options.maxPages || 4, 4),
          scrapeSocials: true,
          forceRefresh: false,
          renderMode: options.renderMode ?? 'auto',
        }),
      });

      if (!response.ok || !response.body) {
        const errData = (await response.json().catch(() => ({}))) as { error?: string };
        const msg = errData.error || 'Could not scan business websites.';
        setLocationRows((prev) => {
          let next = prev;
          for (const key of websiteKeys) {
            next = mergeEnrichmentIntoRows(next, key, { status: 'error', error: msg });
          }
          return next;
        });
        showToast(msg);
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let completed = 0;
      const finishedReports: ScrapeResult[] = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const event = JSON.parse(trimmed) as {
              type: 'start' | 'progress' | 'item' | 'done';
              index?: number;
              status?: 'scanning' | 'done' | 'error';
              result?: ScrapeResult;
              error?: string;
            };
            const key = typeof event.index === 'number' ? websiteKeys[event.index] : undefined;
            if (!key) continue;

            if (event.type === 'progress') {
              setLocationRows((prev) => mergeEnrichmentIntoRows(prev, key, { status: 'scanning' }));
            } else if (event.type === 'item') {
              completed += 1;
              setEnrichmentCompleted(completed);
              if (event.status === 'done' && event.result) {
                finishedReports.push(event.result);
                setLocationRows((prev) =>
                  mergeEnrichmentIntoRows(prev, key, { status: 'done', result: event.result })
                );
              } else {
                setLocationRows((prev) =>
                  mergeEnrichmentIntoRows(prev, key, {
                    status: 'error',
                    error: event.error || 'Scan failed',
                  })
                );
              }
            }
          } catch {
            // Skip malformed NDJSON chunk
          }
        }
      }

      if (finishedReports.length > 0) {
        upsertHistory(finishedReports);
      }
      showToast(`Scanned ${completed} business ${completed === 1 ? 'website' : 'websites'}`);
    } catch {
      setLocationRows((prev) => {
        let next = prev;
        for (const key of websiteKeys) {
          next = mergeEnrichmentIntoRows(next, key, { status: 'error', error: 'Network error' });
        }
        return next;
      });
    } finally {
      setIsEnrichingLocation(false);
    }
  };

  const handleScanSingleLocationPlace = async (row: LocationBusinessRow) => {
    if (!row.websiteUri) return;
    const key = normalizeWebsiteKey(row.websiteUri);
    setLocationRows((prev) => mergeEnrichmentIntoRows(prev, key, { status: 'scanning' }));
    try {
      const response = await fetch('/api/scrape', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: row.websiteUri,
          crawlSubpages: true,
          maxPages: Math.min(options.maxPages || 4, 4),
          scrapeSocials: true,
          forceRefresh: false,
          renderMode: options.renderMode ?? 'auto',
        }),
      });
      const payload = (await response.json()) as ScrapeResult & { error?: string };
      if (!response.ok) {
        setLocationRows((prev) =>
          mergeEnrichmentIntoRows(prev, key, {
            status: 'error',
            error: payload.error || 'Could not scan site',
          })
        );
        return;
      }
      setLocationRows((prev) =>
        mergeEnrichmentIntoRows(prev, key, { status: 'done', result: payload })
      );
      upsertHistory([payload]);
      showToast(`Scanned ${payload.domain}`);
    } catch {
      setLocationRows((prev) =>
        mergeEnrichmentIntoRows(prev, key, { status: 'error', error: 'Network error' })
      );
    }
  };

  const runLocationSearch = async (params: {
    city: string;
    categories: LocationCategoryId[];
    pageSize: number;
    pageToken: string | null;
    append: boolean;
  }) => {
    const requestKey = JSON.stringify(params);
    if (locationInFlightKeyRef.current === requestKey) return;
    locationInFlightKeyRef.current = requestKey;

    setError(null);
    if (params.append) {
      setIsLoadingMoreLocation(true);
    } else {
      setIsLoading(true);
      setActiveResult(null);
      setBatchItems([]);
      setInspectingBatchItem(null);
      setInspectingLocationPlaceId(null);
      setActiveView('scraper');
    }

    try {
      const response = await fetch('/api/places/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          city: params.city,
          categories: params.categories,
          pageSize: params.pageSize,
          pageToken: params.pageToken ?? undefined,
        }),
        cache: 'no-store',
      });

      const payload = (await response.json().catch(() => ({}))) as Partial<LocationSearchResponse> & {
        error?: string;
        code?: string;
      };

      if (payload.quotaExceeded) {
        triggerMapsQuotaBanner();
      }

      if (!response.ok) {
        setError(payload.error || 'Unable to search Google Maps for that city.');
        return;
      }

      const incoming = Array.isArray(payload.places) ? payload.places.map(toBusinessRow) : [];
      const resolvedCity = payload.city || params.city;
      const resolvedCategories =
        Array.isArray(payload.categories) && payload.categories.length > 0
          ? payload.categories
          : params.categories;

      setLocationQuery({
        city: resolvedCity,
        categories: resolvedCategories,
        pageSize: payload.pageSize ?? params.pageSize,
      });
      setLocationNextPageToken(payload.nextPageToken ?? null);
      setLocationPartialErrors(Array.isArray(payload.partialErrors) ? payload.partialErrors : []);

      if (params.append) {
        setLocationRows((prev) => {
          const seen = new Set(prev.map((r) => r.id));
          const merged = [...prev];
          for (const row of incoming) {
            if (!seen.has(row.id)) {
              seen.add(row.id);
              merged.push(row);
            }
          }
          return merged;
        });
        showToast(`Loaded ${incoming.length} more results`);
      } else {
        setLocationSearchId((prev) => prev + 1);
        setLocationRows(incoming);
        showToast(
          incoming.length > 0
            ? `Found ${incoming.length} businesses in ${resolvedCity}`
            : `No matching businesses found in ${resolvedCity}`
        );

        if (autoEnrichLocation && incoming.length > 0) {
          const initialWebsites = incoming
            .map((r) => r.websiteUri)
            .filter((u): u is string => Boolean(u));
          if (initialWebsites.length > 0) {
            void runLocationEnrichment(initialWebsites);
          }
        }
      }
    } catch {
      setError('Network error while contacting Google Maps search. Please try again.');
    } finally {
      if (locationInFlightKeyRef.current === requestKey) {
        locationInFlightKeyRef.current = null;
      }
      setIsLoading(false);
      setIsLoadingMoreLocation(false);
    }
  };

  const handleLoadMoreLocation = async () => {
    if (!locationQuery || !locationNextPageToken || isLoadingMoreLocation) return;
    await runLocationSearch({
      city: locationQuery.city,
      categories: locationQuery.categories,
      pageSize: locationQuery.pageSize,
      pageToken: locationNextPageToken,
      append: true,
    });
  };

  const handleExportLocationWebsiteCsv = () => {
    const csv = buildLocationWebsiteContactsCsv(locationRows);
    const slug = (locationQuery?.city || 'location').replace(/[^a-z0-9-]+/gi, '-').toLowerCase();
    downloadTextFile(csv, `linkscope-website-contacts-${slug}.csv`, 'text/csv;charset=utf-8');
    showToast('Downloaded scanned website contacts CSV');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inputMode === 'location') {
      const cleanedCity = sanitizeCityInput(cityInput);
      if (cleanedCity.length < 2) {
        setError('Please enter a city name such as Dubai, Lahore, London, or New York.');
        return;
      }
      if (selectedCategories.length === 0) {
        setError('Please select at least one business category.');
        return;
      }
      await runLocationSearch({
        city: cleanedCity,
        categories: selectedCategories,
        pageSize: locationPageSize,
        pageToken: null,
        append: false,
      });
      return;
    }

    if (inputMode === 'single') {
      const parsed = parseUrlInput(urlInput, MAX_BATCH_URLS);
      if (parsed.urls.length === 0) {
        setError('Please enter a website URL such as https://example.com.');
        return;
      }
      if (parsed.urls.length > 1) {
        setBatchInput(parsed.urls.join('\n'));
        setInputMode('batch');
        await runBatchScrape(parsed.urls);
        return;
      }
      await runSingleScrape(parsed.urls[0]);
      return;
    }

    const parsed = parseUrlInput(batchInput, MAX_BATCH_URLS);
    if (parsed.urls.length === 0) {
      setError('Please paste one or more website URLs (one per line or comma-separated).');
      return;
    }
    if (parsed.urls.length === 1) {
      await runSingleScrape(parsed.urls[0]);
      return;
    }
    await runBatchScrape(parsed.urls);
  };

  const handleExportSingleCsv = (target: ScrapeResult) => {
    const csv = buildCsv(target);
    downloadTextFile(
      csv,
      `linkscope-${target.domain.replace(/[^a-z0-9.-]/gi, '_')}.csv`,
      'text/csv;charset=utf-8'
    );
    showToast('Downloaded CSV report');
  };

  const handleExportSingleJson = (target: ScrapeResult) => {
    downloadTextFile(
      JSON.stringify(target, null, 2),
      `linkscope-${target.domain.replace(/[^a-z0-9.-]/gi, '_')}.json`,
      'application/json'
    );
    showToast('Downloaded JSON report');
  };

  const handleExportBatchCsv = () => {
    const csv = buildBatchCsv(batchItems);
    downloadTextFile(csv, 'linkscope-batch-report.csv', 'text/csv;charset=utf-8');
    showToast('Downloaded combined batch CSV');
  };

  const handleExportBatchJson = () => {
    downloadTextFile(
      JSON.stringify(
        {
          total: batchItems.length,
          totalDurationMs: batchDurationMs,
          items: batchItems,
        },
        null,
        2
      ),
      'linkscope-batch-report.json',
      'application/json'
    );
    showToast('Downloaded combined batch JSON');
  };

  const handleCopyAllBatchEmails = () => {
    const unique = new Set<string>();
    for (const item of batchItems) {
      for (const email of item.result?.emails ?? []) unique.add(email.value);
    }
    if (unique.size > 0) {
      handleCopyText(Array.from(unique).join('\n'), `${unique.size} emails`);
    }
  };

  const handleCopyAllBatchPhones = () => {
    const unique = new Set<string>();
    for (const item of batchItems) {
      for (const phone of item.result?.phones ?? []) unique.add(phone.normalized);
    }
    if (unique.size > 0) {
      handleCopyText(Array.from(unique).join('\n'), `${unique.size} phone numbers`);
    }
  };

  const inspectingLocationPlace = useMemo(
    () =>
      inspectingLocationPlaceId
        ? locationRows.find((r) => r.id === inspectingLocationPlaceId) ?? null
        : null,
    [inspectingLocationPlaceId, locationRows]
  );

  const hasExportableReport = Boolean(
    inspectingLocationPlace?.enrichmentResult ||
      inspectingBatchItem?.result ||
      activeResult ||
      batchItems.some((i) => i.status === 'done') ||
      locationRows.some((r) => Boolean(r.enrichmentResult))
  );

  const handleHeaderPrimaryAction = () => {
    if (inspectingLocationPlace?.enrichmentResult) {
      handleExportSingleCsv(inspectingLocationPlace.enrichmentResult);
    } else if (inspectingBatchItem?.result) {
      handleExportSingleCsv(inspectingBatchItem.result);
    } else if (activeResult) {
      handleExportSingleCsv(activeResult);
    } else if (batchItems.some((i) => i.status === 'done')) {
      handleExportBatchCsv();
    } else if (locationRows.some((r) => Boolean(r.enrichmentResult))) {
      handleExportLocationWebsiteCsv();
    } else {
      handleLoadSample();
    }
  };

  const handleOpenHistoryReport = (report: ScrapeResult) => {
    setBatchItems([]);
    setInspectingBatchItem(null);
    clearLocationResults();
    setActiveResult(report);
    setUrlInput(report.targetUrl);
    setInputMode('single');
    setError(null);
    setActiveView('scraper');
  };

  const handleDeleteHistoryItem = async (id: string) => {
    if (dbConfigured) {
      setDbHistory((prev) => prev.filter((item) => item.id !== id));
      try {
        await fetch(`/api/history/${encodeURIComponent(id)}`, { method: 'DELETE' });
      } catch {
        // Ignore transient network error
      }
    } else {
      const next = localHistory.filter((item) => item.id !== id);
      persistHistory(next);
    }
    if (activeResult?.id === id) {
      setActiveResult(null);
    }
    showToast('Removed from history');
  };

  const handleClearHistory = async () => {
    if (dbConfigured) {
      setDbHistory([]);
      try {
        await fetch('/api/history', { method: 'DELETE' });
      } catch {
        // Ignore transient network error
      }
    } else {
      persistHistory([]);
    }
    showToast('Scan history cleared');
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#f7f8fa]">
      <MapsQuotaBanner />
      <ScraperHeader
        activeView={activeView}
        onChangeView={setActiveView}
        hasResult={hasExportableReport}
        historyCount={history.length}
        onPrimaryAction={handleHeaderPrimaryAction}
      />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        {usage && (
          <section
            aria-label="Monthly scrape usage"
            className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-slate-900">Monthly scrape usage</p>
                <p className="text-xs text-slate-500">
                  {usage.used.toLocaleString()} of {usage.limit.toLocaleString()} URLs used
                </p>
              </div>
              <p className="text-sm font-semibold text-slate-700">
                {usage.remaining.toLocaleString()} remaining
              </p>
            </div>
            <div
              className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={usage.limit}
              aria-valuenow={usage.used}
              aria-label="Monthly URL quota used"
            >
              <div
                className="h-full rounded-full bg-blue-600"
                style={{ width: `${Math.min(100, (usage.used / usage.limit) * 100)}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Resets {new Date(usage.resetsAt).toLocaleDateString()}
            </p>
          </section>
        )}
        {activeView === 'scraper' && (
          <div className="space-y-8">
            <UrlSearchPanel
              mode={inputMode}
              onModeChange={(nextMode) => {
                setInputMode(nextMode);
                if (error) setError(null);
              }}
              url={urlInput}
              onUrlChange={(val) => {
                setUrlInput(val);
                if (error) setError(null);
              }}
              batchInput={batchInput}
              onBatchInputChange={(val) => {
                setBatchInput(val);
                if (error) setError(null);
              }}
              cityInput={cityInput}
              onCityInputChange={(val) => {
                setCityInput(val);
                if (error) setError(null);
              }}
              selectedCategories={selectedCategories}
              onSelectedCategoriesChange={(cats) => {
                setSelectedCategories(cats);
                if (error) setError(null);
              }}
              locationPageSize={locationPageSize}
              onLocationPageSizeChange={setLocationPageSize}
              autoEnrichLocation={autoEnrichLocation}
              onAutoEnrichLocationChange={setAutoEnrichLocation}
              options={options}
              onOptionsChange={setOptions}
              onSubmit={handleSubmit}
              onLoadSample={handleLoadSample}
              isLoading={isLoading}
              error={error}
            />

            {/* Inspecting one business website drilled down from By Location */}
            {inspectingLocationPlace?.enrichmentResult && locationQuery && (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={() => setInspectingLocationPlaceId(null)}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-700 hover:text-blue-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-sm"
                >
                  <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    Back to businesses in {locationQuery.city} ({locationRows.length})
                  </span>
                </button>
                <ResultsDashboard
                  result={inspectingLocationPlace.enrichmentResult}
                  onExportCsv={() =>
                    handleExportSingleCsv(inspectingLocationPlace.enrichmentResult!)
                  }
                  onExportJson={() =>
                    handleExportSingleJson(inspectingLocationPlace.enrichmentResult!)
                  }
                  onCopyText={handleCopyText}
                />
              </div>
            )}

            {/* By Location Google Maps Results */}
            {!isLoading && !inspectingLocationPlace && locationQuery && (
              <LocationResultsView
                key={locationSearchId}
                city={locationQuery.city}
                searchedCategories={locationQuery.categories}
                rows={locationRows}
                partialErrors={locationPartialErrors}
                nextPageToken={locationNextPageToken}
                mapsApiKey={mapsApiKey}
                isLoadingMore={isLoadingMoreLocation}
                isEnriching={isEnrichingLocation}
                enrichmentCompleted={enrichmentCompleted}
                enrichmentTotal={enrichmentTotal}
                onScanWebsites={(urls) => void runLocationEnrichment(urls)}
                onScanSinglePlace={(row) => void handleScanSingleLocationPlace(row)}
                onInspectPlace={(row) => setInspectingLocationPlaceId(row.id)}
                onLoadMore={() => void handleLoadMoreLocation()}
                onExportWebsiteCsv={handleExportLocationWebsiteCsv}
                onCopyText={handleCopyText}
              />
            )}

            {/* Inspecting one website drilled down from batch */}
            {!inspectingLocationPlace && inspectingBatchItem?.result && (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={() => setInspectingBatchItem(null)}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-700 hover:text-blue-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-sm"
                >
                  <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Back to batch results ({batchItems.length} websites)</span>
                </button>
                <ResultsDashboard
                  result={inspectingBatchItem.result}
                  onExportCsv={() => handleExportSingleCsv(inspectingBatchItem.result!)}
                  onExportJson={() => handleExportSingleJson(inspectingBatchItem.result!)}
                  onCopyText={handleCopyText}
                />
              </div>
            )}

            {/* Progressive Batch Results */}
            {!inspectingLocationPlace && !inspectingBatchItem && batchItems.length > 0 && (
              <BatchResultsView
                items={batchItems}
                isRunning={isLoading}
                totalDurationMs={batchDurationMs}
                onInspectItem={(item) => setInspectingBatchItem(item)}
                onExportCsv={handleExportBatchCsv}
                onExportJson={handleExportBatchJson}
                onCopyAllEmails={handleCopyAllBatchEmails}
                onCopyAllPhones={handleCopyAllBatchPhones}
              />
            )}

            {/* Single Scrape or Location Search Loading Skeleton */}
            {isLoading && batchItems.length === 0 && (
              <div
                aria-live="polite"
                aria-busy="true"
                className="space-y-4 rounded-lg border border-slate-200 bg-white p-6"
              >
                <div className="flex items-center justify-between text-sm text-slate-600">
                  <span className="font-medium text-slate-900">
                    {inputMode === 'location'
                      ? 'Searching Google Maps for businesses in that city…'
                      : 'Scanning website pages and linked social profiles…'}
                  </span>
                  <span className="text-xs text-slate-500">
                    {inputMode === 'location' ? 'Live lookup' : 'Extracting contacts'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                  {[0, 1, 2, 3].map((idx) => (
                    <div key={idx} className="h-20 animate-pulse rounded-md bg-slate-100" />
                  ))}
                </div>
                <div className="space-y-2.5 pt-2">
                  {[0, 1, 2, 3].map((idx) => (
                    <div key={idx} className="h-10 animate-pulse rounded-md bg-slate-100" />
                  ))}
                </div>
              </div>
            )}

            {/* Single Scrape Result */}
            {!isLoading &&
              !inspectingLocationPlace &&
              !inspectingBatchItem &&
              !locationQuery &&
              batchItems.length === 0 &&
              activeResult && (
                <ResultsDashboard
                  result={activeResult}
                  onExportCsv={() => handleExportSingleCsv(activeResult)}
                  onExportJson={() => handleExportSingleJson(activeResult)}
                  onCopyText={handleCopyText}
                />
              )}

            {/* Empty State Capabilities Strip */}
            {!isLoading &&
              !inspectingLocationPlace &&
              !inspectingBatchItem &&
              !locationQuery &&
              batchItems.length === 0 &&
              !activeResult && (
                <section
                  aria-label="What LinkScope extracts"
                  className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 sm:grid-cols-2 lg:grid-cols-4"
                >
                  <div className="bg-white p-5">
                    <Mail className="h-5 w-5 text-blue-700" aria-hidden="true" />
                    <h2 className="mt-3 font-display text-sm font-semibold text-slate-900">
                      Email addresses
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      Finds mailto links, structured JSON-LD fields, visible text emails, and obfuscated addresses.
                    </p>
                  </div>

                  <div className="bg-white p-5">
                    <Phone className="h-5 w-5 text-blue-700" aria-hidden="true" />
                    <h2 className="mt-3 font-display text-sm font-semibold text-slate-900">
                      Phone &amp; WhatsApp
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      Extracts tel links, wa.me numbers, and formatted international or local phone numbers.
                    </p>
                  </div>

                  <div className="bg-white p-5">
                    <Share2 className="h-5 w-5 text-blue-700" aria-hidden="true" />
                    <h2 className="mt-3 font-display text-sm font-semibold text-slate-900">
                      Social media profiles
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      Detects 13 platforms and reads public profile metadata for emails, phones, and external links.
                    </p>
                  </div>

                  <div className="bg-white p-5">
                    <MapPin className="h-5 w-5 text-blue-700" aria-hidden="true" />
                    <h2 className="mt-3 font-display text-sm font-semibold text-slate-900">
                      By city &amp; bulk export
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      Find cafes, restaurants, law firms, real estate, and clinics by city via Google Maps, then scan websites and export contacts.
                    </p>
                  </div>
                </section>
              )}
          </div>
        )}

        {activeView === 'history' && (
          <HistoryView
            history={history}
            activeId={activeResult?.id ?? null}
            storageMode={dbConfigured ? 'database' : 'local'}
            onOpenReport={handleOpenHistoryReport}
            onDeleteReport={handleDeleteHistoryItem}
            onClearAll={handleClearHistory}
            onStartNew={() => setActiveView('scraper')}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-4 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div className="flex items-center gap-2">
            <Globe className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <span>LinkScope — Public website &amp; social contact extraction tool</span>
          </div>
          <div className="flex items-center gap-4">
            <span>Single &amp; multi-website CSV / JSON export</span>
            <Link
              href="/docs"
              className="inline-flex items-center gap-1 font-medium text-slate-600 transition-colors hover:text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-sm"
            >
              <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>API Docs</span>
            </Link>
          </div>
        </div>
      </footer>

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            role="status"
            aria-live="polite"
            className="fixed right-5 bottom-5 z-50 inline-flex items-center gap-2 rounded-md bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg"
          >
            <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            <span>{toast}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
