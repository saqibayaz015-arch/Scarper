'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Check, Globe, Link2, Lock, Mail, Phone, Share2 } from 'lucide-react';
import {
  buildBatchCsv,
  extractDomainLabel,
  MAX_BATCH_URLS,
  parseUrlInput,
} from '@/lib/batch-utils';
import { buildCsv, downloadTextFile } from '@/lib/client-utils';
import { SAMPLE_SCRAPE_RESULT } from '@/lib/sample-data';
import type {
  BatchItemResult,
  ScrapeEngineUsed,
  ScrapeOptions,
  ScrapeResult,
} from '@/lib/types';
import { BatchResultsView } from './BatchResultsView';
import { HistoryView } from './HistoryView';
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

export function ScraperWorkspace() {
  const [activeView, setActiveView] = useState<WorkspaceView>('scraper');
  const [inputMode, setInputMode] = useState<ScrapeInputMode>('single');
  const [urlInput, setUrlInput] = useState('');
  const [batchInput, setBatchInput] = useState('');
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

  const localHistory = useSyncExternalStore(
    subscribeHistory,
    readHistorySnapshot,
    () => EMPTY_HISTORY
  );
  const [dbConfigured, setDbConfigured] = useState(false);
  const [dbHistory, setDbHistory] = useState<ScrapeResult[]>([]);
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

  const handleLoadSample = () => {
    setError(null);
    setInputMode('single');
    setBatchItems([]);
    setInspectingBatchItem(null);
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
    }
  };

  const runBatchScrape = async (urls: string[]) => {
    setError(null);
    setIsLoading(true);
    setActiveResult(null);
    setInspectingBatchItem(null);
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
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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

  const hasExportableReport = Boolean(
    inspectingBatchItem?.result || activeResult || batchItems.some((i) => i.status === 'done')
  );

  const handleHeaderPrimaryAction = () => {
    if (inspectingBatchItem?.result) {
      handleExportSingleCsv(inspectingBatchItem.result);
    } else if (activeResult) {
      handleExportSingleCsv(activeResult);
    } else if (batchItems.some((i) => i.status === 'done')) {
      handleExportBatchCsv();
    } else {
      handleLoadSample();
    }
  };

  const handleOpenHistoryReport = (report: ScrapeResult) => {
    setBatchItems([]);
    setInspectingBatchItem(null);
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
      <ScraperHeader
        activeView={activeView}
        onChangeView={setActiveView}
        hasResult={hasExportableReport}
        historyCount={history.length}
        onPrimaryAction={handleHeaderPrimaryAction}
      />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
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
              options={options}
              onOptionsChange={setOptions}
              onSubmit={handleSubmit}
              onLoadSample={handleLoadSample}
              isLoading={isLoading}
              error={error}
            />

            {/* Inspecting one website drilled down from batch */}
            {inspectingBatchItem?.result && (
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
            {!inspectingBatchItem && batchItems.length > 0 && (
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

            {/* Single Scrape Loading Skeleton */}
            {isLoading && batchItems.length === 0 && (
              <div
                aria-live="polite"
                aria-busy="true"
                className="space-y-4 rounded-lg border border-slate-200 bg-white p-6"
              >
                <div className="flex items-center justify-between text-sm text-slate-600">
                  <span className="font-medium text-slate-900">
                    Scanning website pages and linked social profiles…
                  </span>
                  <span className="text-xs text-slate-500">Extracting contacts</span>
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
            {!isLoading && !inspectingBatchItem && batchItems.length === 0 && activeResult && (
              <ResultsDashboard
                result={activeResult}
                onExportCsv={() => handleExportSingleCsv(activeResult)}
                onExportJson={() => handleExportSingleJson(activeResult)}
                onCopyText={handleCopyText}
              />
            )}

            {/* Empty State Capabilities Strip */}
            {!isLoading && !inspectingBatchItem && batchItems.length === 0 && !activeResult && (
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
                  <Link2 className="h-5 w-5 text-blue-700" aria-hidden="true" />
                  <h2 className="mt-3 font-display text-sm font-semibold text-slate-900">
                    Links &amp; bulk export
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    Collects internal and external website links with instant CSV and JSON exports for single or batch scans.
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
