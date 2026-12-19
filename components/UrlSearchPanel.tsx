'use client';

import { useMemo } from 'react';
import { AlertCircle, ArrowRight, Globe, Layers, Loader2 } from 'lucide-react';
import { MAX_BATCH_URLS, parseUrlInput } from '@/lib/batch-utils';
import type { RenderMode, ScrapeOptions } from '@/lib/types';

export type ScrapeInputMode = 'single' | 'batch';

interface UrlSearchPanelProps {
  mode: ScrapeInputMode;
  onModeChange: (mode: ScrapeInputMode) => void;
  url: string;
  onUrlChange: (value: string) => void;
  batchInput: string;
  onBatchInputChange: (value: string) => void;
  options: ScrapeOptions;
  onOptionsChange: (options: ScrapeOptions) => void;
  onSubmit: (e: React.FormEvent) => void;
  onLoadSample: () => void;
  isLoading: boolean;
  error: string | null;
}

export function UrlSearchPanel({
  mode,
  onModeChange,
  url,
  onUrlChange,
  batchInput,
  onBatchInputChange,
  options,
  onOptionsChange,
  onSubmit,
  onLoadSample,
  isLoading,
  error,
}: UrlSearchPanelProps) {
  const parsedBatch = useMemo(() => parseUrlInput(batchInput, MAX_BATCH_URLS), [batchInput]);

  const handleSingleChange = (nextVal: string) => {
    // Seamlessly switch to batch mode if the user pastes multiple links separated by newline or comma
    if (/[\r\n,;]/.test(nextVal)) {
      const check = parseUrlInput(nextVal, MAX_BATCH_URLS);
      if (check.urls.length > 1) {
        onBatchInputChange(check.urls.join('\n'));
        onModeChange('batch');
        return;
      }
    }
    onUrlChange(nextVal);
  };

  return (
    <section
      aria-label="Website URL scraper form"
      className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="max-w-2xl">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl [text-wrap:balance]">
            Extract website &amp; social contact data
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:text-[15px]">
            Scrape one website or run up to {MAX_BATCH_URLS} websites in parallel to collect
            emails, phone numbers, internal and external links, and social media profiles.
          </p>
        </div>

        {/* Mode Switcher */}
        <div
          role="group"
          aria-label="Scan mode"
          className="inline-flex items-center gap-1 self-start rounded-lg bg-slate-100 p-1 shrink-0"
        >
          <button
            type="button"
            disabled={isLoading}
            onClick={() => onModeChange('single')}
            aria-pressed={mode === 'single'}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
              mode === 'single'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Single URL</span>
          </button>
          <button
            type="button"
            disabled={isLoading}
            onClick={() => onModeChange('batch')}
            aria-pressed={mode === 'batch'}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
              mode === 'batch'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Multiple URLs</span>
          </button>
        </div>
      </div>

      <form onSubmit={onSubmit} className="mt-5" noValidate>
        {mode === 'single' ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-stretch">
            <div className="relative flex-1">
              <label htmlFor="target-url" className="sr-only">
                Website URL
              </label>
              <Globe
                className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="target-url"
                type="url"
                inputMode="url"
                autoComplete="url"
                placeholder="https://example.com"
                value={url}
                onChange={(e) => handleSingleChange(e.target.value)}
                disabled={isLoading}
                aria-invalid={error ? 'true' : undefined}
                aria-describedby={error ? 'scrape-error-message' : undefined}
                className="h-11 w-full rounded-md border border-slate-300 bg-white pr-4 pl-10 font-mono text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-blue-700 px-6 text-sm font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-blue-700/70"
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
                  <span>Scraping…</span>
                </>
              ) : (
                <>
                  <span>Scrape Website</span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <label htmlFor="batch-urls" className="font-medium text-slate-700">
                  Website URLs (one per line or comma-separated, max {MAX_BATCH_URLS})
                </label>
                <span className="text-slate-500 tabular-nums">
                  {parsedBatch.urls.length} website{parsedBatch.urls.length === 1 ? '' : 's'} detected
                  {parsedBatch.ignoredDuplicates > 0 &&
                    ` · ${parsedBatch.ignoredDuplicates} duplicate skipped`}
                  {parsedBatch.truncated > 0 && ` · ${parsedBatch.truncated} over limit`}
                </span>
              </div>
              <textarea
                id="batch-urls"
                rows={4}
                placeholder={'https://example.com\nhttps://iana.org\nhttps://wikipedia.org'}
                value={batchInput}
                onChange={(e) => onBatchInputChange(e.target.value)}
                disabled={isLoading}
                aria-invalid={error ? 'true' : undefined}
                aria-describedby={error ? 'scrape-error-message' : undefined}
                className="w-full resize-y rounded-md border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                Runs 4 websites concurrently and streams each result as soon as it finishes.
              </p>
              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-blue-700 px-6 text-sm font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-blue-700/70"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
                    <span>Scanning batch…</span>
                  </>
                ) : (
                  <>
                    <span>
                      {parsedBatch.urls.length > 1
                        ? `Scrape ${parsedBatch.urls.length} Websites`
                        : 'Scrape Websites'}
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-slate-100 pt-4 text-sm text-slate-700">
          <label className="inline-flex cursor-pointer items-center gap-2 select-none">
            <input
              type="checkbox"
              checked={options.crawlSubpages}
              onChange={(e) =>
                onOptionsChange({ ...options, crawlSubpages: e.target.checked })
              }
              disabled={isLoading}
              className="h-4 w-4 rounded border-slate-300 text-blue-700 accent-blue-700 focus:ring-blue-600"
            />
            <span className="whitespace-nowrap">Crawl contact &amp; about pages</span>
          </label>

          <label className="inline-flex items-center gap-2">
            <span className="text-slate-600 whitespace-nowrap">Max pages</span>
            <select
              value={options.maxPages}
              disabled={isLoading || !options.crawlSubpages}
              onChange={(e) =>
                onOptionsChange({
                  ...options,
                  maxPages: Number.parseInt(e.target.value, 10),
                })
              }
              className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-sm font-medium text-slate-800 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20 disabled:bg-slate-50 disabled:text-slate-400"
            >
              <option value={1}>1</option>
              <option value={3}>3</option>
              <option value={4}>4</option>
              <option value={6}>6</option>
              <option value={8}>8</option>
            </select>
          </label>

          <label className="inline-flex items-center gap-2">
            <span className="text-slate-600 whitespace-nowrap">Engine</span>
            <select
              value={options.renderMode ?? 'auto'}
              disabled={isLoading}
              onChange={(e) =>
                onOptionsChange({
                  ...options,
                  renderMode: e.target.value as RenderMode,
                })
              }
              className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-sm font-medium text-slate-800 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20 disabled:bg-slate-50 disabled:text-slate-400"
            >
              <option value="auto">Auto</option>
              <option value="fast">Fast HTTP</option>
              <option value="browser">Playwright JS</option>
            </select>
          </label>

          <label className="inline-flex cursor-pointer items-center gap-2 select-none">
            <input
              type="checkbox"
              checked={options.scrapeSocials}
              onChange={(e) =>
                onOptionsChange({ ...options, scrapeSocials: e.target.checked })
              }
              disabled={isLoading}
              className="h-4 w-4 rounded border-slate-300 text-blue-700 accent-blue-700 focus:ring-blue-600"
            />
            <span className="whitespace-nowrap">Read social media profiles</span>
          </label>

          <label className="inline-flex cursor-pointer items-center gap-2 select-none">
            <input
              type="checkbox"
              checked={Boolean(options.forceRefresh)}
              onChange={(e) =>
                onOptionsChange({ ...options, forceRefresh: e.target.checked })
              }
              disabled={isLoading}
              className="h-4 w-4 rounded border-slate-300 text-blue-700 accent-blue-700 focus:ring-blue-600"
            />
            <span className="whitespace-nowrap">Bypass cache</span>
          </label>

          <button
            type="button"
            onClick={onLoadSample}
            disabled={isLoading}
            className="text-sm font-medium text-blue-700 hover:text-blue-800 hover:underline whitespace-nowrap shrink-0 sm:ml-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 rounded-sm"
          >
            Load sample report
          </button>
        </div>

        {error && (
          <div
            id="scrape-error-message"
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
      </form>
    </section>
  );
}
