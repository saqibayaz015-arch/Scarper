'use client';

import { useMemo } from 'react';
import { AlertCircle, ArrowRight, Globe, Layers, Loader2, MapPin } from 'lucide-react';
import { MAX_BATCH_URLS, parseUrlInput } from '@/lib/batch-utils';
import {
  DEFAULT_LOCATION_CATEGORIES,
  LOCATION_CATEGORIES,
  type LocationCategoryId,
} from '@/lib/location-types';
import type { RenderMode, ScrapeOptions } from '@/lib/types';

export type ScrapeInputMode = 'single' | 'batch' | 'location';

interface UrlSearchPanelProps {
  mode: ScrapeInputMode;
  onModeChange: (mode: ScrapeInputMode) => void;
  url: string;
  onUrlChange: (value: string) => void;
  batchInput: string;
  onBatchInputChange: (value: string) => void;
  cityInput: string;
  onCityInputChange: (value: string) => void;
  selectedCategories: LocationCategoryId[];
  onSelectedCategoriesChange: (categories: LocationCategoryId[]) => void;
  locationPageSize: number;
  onLocationPageSizeChange: (size: number) => void;
  autoEnrichLocation: boolean;
  onAutoEnrichLocationChange: (value: boolean) => void;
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
  cityInput,
  onCityInputChange,
  selectedCategories,
  onSelectedCategoriesChange,
  locationPageSize,
  onLocationPageSizeChange,
  autoEnrichLocation,
  onAutoEnrichLocationChange,
  options,
  onOptionsChange,
  onSubmit,
  onLoadSample,
  isLoading,
  error,
}: UrlSearchPanelProps) {
  const parsedBatch = useMemo(() => parseUrlInput(batchInput, MAX_BATCH_URLS), [batchInput]);
  const allCategoriesSelected = selectedCategories.length === LOCATION_CATEGORIES.length;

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

  const toggleCategory = (id: LocationCategoryId) => {
    if (selectedCategories.includes(id)) {
      if (selectedCategories.length === 1) return; // Keep at least one selected
      onSelectedCategoriesChange(selectedCategories.filter((c) => c !== id));
    } else {
      onSelectedCategoriesChange([...selectedCategories, id]);
    }
  };

  return (
    <section
      aria-label="Website URL scraper form"
      className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6"
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="max-w-2xl">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl [text-wrap:balance]">
            Extract website &amp; social contact data
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:text-[15px]">
            {mode === 'location'
              ? 'Find cafes, restaurants, law firms, real estate agencies, and clinics in any city via Google Maps, then scan their public websites for emails and social links.'
              : `Scrape one website, run up to ${MAX_BATCH_URLS} websites in parallel, or discover businesses by city to collect emails, phone numbers, links, and social profiles.`}
          </p>
        </div>

        {/* Mode Switcher */}
        <div
          role="group"
          aria-label="Scan mode"
          className="inline-flex max-w-full flex-wrap items-center gap-1 self-start rounded-lg bg-slate-100 p-1 shrink-0"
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
          <button
            type="button"
            disabled={isLoading}
            onClick={() => onModeChange('location')}
            aria-pressed={mode === 'location'}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
              mode === 'location'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>By Location</span>
          </button>
        </div>
      </div>

      <form onSubmit={onSubmit} className="mt-5" noValidate>
        {mode === 'single' && (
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
        )}

        {mode === 'batch' && (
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

        {mode === 'location' && (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-stretch">
              <div className="relative flex-1">
                <label htmlFor="target-city" className="sr-only">
                  City or location
                </label>
                <MapPin
                  className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="target-city"
                  type="text"
                  autoComplete="off"
                  placeholder="Enter any city (e.g. Dubai, Lahore, London, New York)"
                  value={cityInput}
                  onChange={(e) => onCityInputChange(e.target.value)}
                  disabled={isLoading}
                  aria-invalid={error ? 'true' : undefined}
                  aria-describedby={error ? 'scrape-error-message' : undefined}
                  className="h-11 w-full rounded-md border border-slate-300 bg-white pr-4 pl-10 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20 disabled:bg-slate-50 disabled:text-slate-500"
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
                    <span>Searching Maps…</span>
                  </>
                ) : (
                  <>
                    <span>Find Businesses</span>
                    <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-700">
                  Business categories ({selectedCategories.length} selected)
                </span>
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() =>
                    onSelectedCategoriesChange(
                      allCategoriesSelected
                        ? [...DEFAULT_LOCATION_CATEGORIES]
                        : LOCATION_CATEGORIES.map((c) => c.id)
                    )
                  }
                  className="font-medium text-blue-700 hover:text-blue-800 hover:underline disabled:opacity-50"
                >
                  {allCategoriesSelected ? 'Reset to Cafes' : 'Select all 5'}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Business categories">
                {LOCATION_CATEGORIES.map((cat) => {
                  const active = selectedCategories.includes(cat.id);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      disabled={isLoading}
                      aria-pressed={active}
                      onClick={() => toggleCategory(cat.id)}
                      className={`inline-flex h-9 items-center rounded-md border px-3 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-50 ${
                        active
                          ? 'border-blue-700 bg-blue-50 text-blue-800'
                          : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50'
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Options Row */}
        {mode === 'location' ? (
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-slate-100 pt-4 text-[13px] text-slate-700">
            <label className="inline-flex items-center gap-2">
              <span className="text-slate-600 whitespace-nowrap">Results / category</span>
              <select
                value={locationPageSize}
                disabled={isLoading}
                onChange={(e) => onLocationPageSizeChange(Number.parseInt(e.target.value, 10))}
                className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20 disabled:bg-slate-50 disabled:text-slate-400"
              >
                <option value={5}>5</option>
                <option value={10}>10</option>
                <option value={20}>20</option>
              </select>
            </label>

            <label className="inline-flex cursor-pointer items-center gap-2 select-none">
              <input
                type="checkbox"
                checked={autoEnrichLocation}
                onChange={(e) => onAutoEnrichLocationChange(e.target.checked)}
                disabled={isLoading}
                className="h-4 w-4 rounded border-slate-300 text-blue-700 accent-blue-700 focus:ring-blue-600"
              />
              <span>Auto-scan first {MAX_BATCH_URLS} websites for emails &amp; socials</span>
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
                className="h-8 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20 disabled:bg-slate-50 disabled:text-slate-400"
              >
                <option value="auto">Auto</option>
                <option value="fast">Fast HTTP</option>
                <option value="browser">Playwright JS</option>
              </select>
            </label>

            <span className="text-xs text-slate-500 tabular-nums lg:ml-auto">
              {selectedCategories.length} Maps{' '}
              {selectedCategories.length === 1 ? 'query' : 'queries'} per search
            </span>
          </div>
        ) : (
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-slate-100 pt-4 text-[13px] text-slate-700">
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
                className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-800 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20 disabled:bg-slate-50 disabled:text-slate-400"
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
                className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-800 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20 disabled:bg-slate-50 disabled:text-slate-400"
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
              className="text-[13px] font-medium text-blue-700 hover:text-blue-800 hover:underline whitespace-nowrap shrink-0 lg:ml-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 rounded-sm"
            >
              Load sample report
            </button>
          </div>
        )}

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
