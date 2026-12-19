'use client';

import { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowUpRight,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  Mail,
  Map as MapIcon,
  MapPin,
  RefreshCw,
  Search,
  Star,
} from 'lucide-react';
import { extractDomainLabel, MAX_BATCH_URLS } from '@/lib/batch-utils';
import { safeExternalHref } from '@/lib/client-utils';
import {
  LOCATION_CATEGORY_MAP,
  type LocationBusinessRow,
  type LocationCategoryId,
  type LocationSearchPartialError,
} from '@/lib/location-types';

const LocationMapView = dynamic(
  () => import('./LocationMapView').then((mod) => mod.LocationMapView),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[360px] w-full items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-xs text-slate-500">
        Loading interactive map…
      </div>
    ),
  }
);

const CATEGORY_DOT_CLASS: Record<LocationCategoryId, string> = {
  cafe: 'bg-amber-700',
  restaurant: 'bg-rose-700',
  lawyer: 'bg-blue-700',
  real_estate_agency: 'bg-emerald-700',
  medical_clinic: 'bg-teal-700',
};

interface LocationResultsViewProps {
  city: string;
  searchedCategories: LocationCategoryId[];
  rows: LocationBusinessRow[];
  partialErrors: LocationSearchPartialError[];
  nextPageToken: string | null;
  mapsApiKey: string;
  isLoadingMore: boolean;
  isEnriching: boolean;
  enrichmentCompleted: number;
  enrichmentTotal: number;
  onScanWebsites: (urls: string[]) => void;
  onScanSinglePlace: (row: LocationBusinessRow) => void;
  onInspectPlace: (row: LocationBusinessRow) => void;
  onLoadMore: () => void;
  onExportWebsiteCsv: () => void;
  onCopyText: (text: string, label: string) => void;
}

export function LocationResultsView({
  city,
  searchedCategories,
  rows,
  partialErrors,
  nextPageToken,
  mapsApiKey,
  isLoadingMore,
  isEnriching,
  enrichmentCompleted,
  enrichmentTotal,
  onScanWebsites,
  onScanSinglePlace,
  onInspectPlace,
  onLoadMore,
  onExportWebsiteCsv,
  onCopyText,
}: LocationResultsViewProps) {
  const [showMap, setShowMap] = useState(true);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<LocationCategoryId | 'all'>('all');
  const [onlyWithWebsite, setOnlyWithWebsite] = useState(false);
  const [onlyWithEmail, setOnlyWithEmail] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const stats = useMemo(() => {
    let withWebsite = 0;
    let scannedCount = 0;
    let totalEmails = 0;
    let totalSocials = 0;
    let withPhone = 0;
    let mappableCount = 0;
    for (const row of rows) {
      if (row.websiteUri) withWebsite += 1;
      if (row.phone) withPhone += 1;
      if (row.location) mappableCount += 1;
      if (row.enrichmentResult) {
        scannedCount += 1;
        totalEmails += row.enrichmentResult.emails.length;
        totalSocials += row.enrichmentResult.socials.length;
      }
    }
    return { withWebsite, scannedCount, totalEmails, totalSocials, withPhone, mappableCount };
  }, [rows]);

  const filteredRows = useMemo(() => {
    return rows.filter((row) => {
      if (activeCategoryFilter !== 'all' && row.category !== activeCategoryFilter) return false;
      if (onlyWithWebsite && !row.websiteUri) return false;
      if (onlyWithEmail && !(row.enrichmentResult && row.enrichmentResult.emails.length > 0)) {
        return false;
      }
      return true;
    });
  }, [rows, activeCategoryFilter, onlyWithWebsite, onlyWithEmail]);

  const validSelectedIds = useMemo(() => {
    const idSet = new Set(rows.filter((r) => Boolean(r.websiteUri)).map((r) => r.id));
    return selectedIds.filter((id) => idSet.has(id));
  }, [rows, selectedIds]);

  const unscannedWebsites = useMemo(() => {
    const seen = new Set<string>();
    const urls: string[] = [];
    for (const row of filteredRows) {
      if (!row.websiteUri) continue;
      if (row.enrichmentStatus !== 'idle' && row.enrichmentStatus !== 'error') continue;
      const key = row.websiteUri.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      urls.push(row.websiteUri);
      if (urls.length >= MAX_BATCH_URLS) break;
    }
    return urls;
  }, [filteredRows]);

  const selectedWebsiteUrls = useMemo(() => {
    const urls: string[] = [];
    for (const id of validSelectedIds) {
      const found = rows.find((r) => r.id === id);
      if (found?.websiteUri) urls.push(found.websiteUri);
      if (urls.length >= MAX_BATCH_URLS) break;
    }
    return urls;
  }, [validSelectedIds, rows]);

  const toggleRowSelection = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= MAX_BATCH_URLS) return prev;
      return [...prev, id];
    });
  };

  const handleBulkScanClick = () => {
    const targetUrls = selectedWebsiteUrls.length > 0 ? selectedWebsiteUrls : unscannedWebsites;
    if (targetUrls.length === 0) return;
    setSelectedIds([]);
    onScanWebsites(targetUrls);
  };

  const progressRatio = enrichmentTotal > 0 ? enrichmentCompleted / enrichmentTotal : 0;

  return (
    <motion.section
      aria-label={`Google Maps business results for ${city}`}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-5"
    >
      {/* Results Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1 font-medium text-slate-700">
              <MapPin className="h-3.5 w-3.5 text-blue-700 shrink-0" aria-hidden="true" />
              Live Google Maps directory
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{rows.length} businesses</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{stats.withWebsite} with website</span>
          </div>
          <h2 className="mt-1 font-display text-xl font-semibold tracking-tight text-slate-900">
            Businesses in {city}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {mapsApiKey && stats.mappableCount > 0 && (
            <button
              type="button"
              onClick={() => setShowMap((prev) => !prev)}
              aria-pressed={showMap}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <MapIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{showMap ? 'Hide map' : 'Show map'}</span>
            </button>
          )}

          <button
            type="button"
            disabled={isEnriching || (selectedWebsiteUrls.length === 0 && unscannedWebsites.length === 0)}
            onClick={handleBulkScanClick}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-blue-700/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
          >
            {isEnriching ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
                <span className="tabular-nums">
                  Scanning {enrichmentCompleted}/{enrichmentTotal}…
                </span>
              </>
            ) : selectedWebsiteUrls.length > 0 ? (
              <>
                <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Scan {selectedWebsiteUrls.length} selected</span>
              </>
            ) : unscannedWebsites.length > 0 ? (
              <>
                <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Scan {unscannedWebsites.length} websites</span>
              </>
            ) : (
              <>
                <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Websites scanned</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={stats.totalEmails === 0 && stats.totalSocials === 0 && stats.scannedCount === 0}
            onClick={onExportWebsiteCsv}
            title="Exports contacts extracted from scanned business websites (with Place ID reference)"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Website Contacts CSV</span>
          </button>
        </div>
      </div>

      {/* Streaming Website Enrichment Progress */}
      {isEnriching && enrichmentTotal > 0 && (
        <div
          aria-live="polite"
          className="space-y-1.5 rounded-lg border border-blue-200 bg-blue-50/60 px-4 py-3"
        >
          <div className="flex items-center justify-between text-xs text-blue-900">
            <span className="font-medium">
              Extracting public emails &amp; social links from business websites…
            </span>
            <span className="font-mono tabular-nums">
              {enrichmentCompleted} / {enrichmentTotal}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-blue-200/80" aria-hidden="true">
            <div
              className="h-full origin-left bg-blue-700 transition-transform duration-200 ease-out"
              style={{ transform: `scaleX(${Math.max(0.06, progressRatio)})` }}
            />
          </div>
        </div>
      )}

      {/* Partial Category Warnings */}
      {partialErrors.length > 0 && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <div className="space-y-0.5">
            {partialErrors.map((err) => (
              <p key={err.category}>
                <span className="font-semibold">
                  {LOCATION_CATEGORY_MAP[err.category]?.label ?? err.category}:
                </span>{' '}
                {err.message}
              </p>
            ))}
          </div>
        </div>
      )}

      {/* 4-Column Metric Strip */}
      <div className="grid grid-cols-2 divide-x divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white lg:grid-cols-4 lg:divide-y-0">
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Businesses found</div>
          <div className="mt-1 font-display text-2xl font-semibold text-slate-900 tabular-nums">
            {rows.length}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {stats.withPhone} with phone
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Websites listed</div>
          <div className="mt-1 font-display text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.withWebsite}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {stats.scannedCount} scanned for contacts
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Emails extracted</div>
          <div className="mt-1 font-display text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.totalEmails}
          </div>
          <div className="mt-1 text-xs text-slate-500">From scanned websites</div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Social links</div>
          <div className="mt-1 font-display text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.totalSocials}
          </div>
          <div className="mt-1 text-xs text-slate-500">From scanned websites</div>
        </div>
      </div>

      {/* Interactive Google Map */}
      {showMap && mapsApiKey && stats.mappableCount > 0 && (
        <LocationMapView
          apiKey={mapsApiKey}
          places={filteredRows}
          selectedPlaceId={selectedPlaceId}
          onSelectPlace={setSelectedPlaceId}
        />
      )}

      {/* Empty State */}
      {rows.length === 0 ? (
        <div className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center">
          <MapPin className="mx-auto h-6 w-6 text-slate-400" aria-hidden="true" />
          <h3 className="mt-3 font-display text-base font-semibold text-slate-900">
            No matching businesses found
          </h3>
          <p className="mt-1 text-sm text-slate-600">
            Try adding a country name (for example, &ldquo;{city}, UK&rdquo;) or choosing a broader category.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          {/* Category & Field Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by category">
              {searchedCategories.length > 1 && (
                <button
                  type="button"
                  onClick={() => setActiveCategoryFilter('all')}
                  aria-pressed={activeCategoryFilter === 'all'}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                    activeCategoryFilter === 'all'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  All ({rows.length})
                </button>
              )}
              {searchedCategories.map((cat) => {
                const count = rows.filter((r) => r.category === cat).length;
                const active = activeCategoryFilter === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() =>
                      setActiveCategoryFilter(
                        searchedCategories.length === 1 ? 'all' : active ? 'all' : cat
                      )
                    }
                    aria-pressed={active || searchedCategories.length === 1}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                      active || searchedCategories.length === 1
                        ? 'bg-slate-100 text-slate-900'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${CATEGORY_DOT_CLASS[cat]}`}
                      aria-hidden="true"
                    />
                    <span>{LOCATION_CATEGORY_MAP[cat].label}</span>
                    <span className="text-slate-500 tabular-nums">({count})</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
              <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
                <input
                  type="checkbox"
                  checked={onlyWithWebsite}
                  onChange={(e) => setOnlyWithWebsite(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 accent-blue-700"
                />
                <span className="whitespace-nowrap">Has website</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
                <input
                  type="checkbox"
                  checked={onlyWithEmail}
                  onChange={(e) => setOnlyWithEmail(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 accent-blue-700"
                />
                <span className="whitespace-nowrap">Has email</span>
              </label>
            </div>
          </div>

          {/* Results Table */}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="w-10 py-3 pr-2 pl-4 sm:pl-5">
                    <span className="sr-only">Select</span>
                  </th>
                  <th className="py-3 pr-4 pl-1">Business</th>
                  <th className="px-3 py-3">Address</th>
                  <th className="px-3 py-3">Phone</th>
                  <th className="px-3 py-3">Website</th>
                  <th className="py-3 pr-5 pl-3">Emails &amp; Socials (from site)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 align-top">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-xs text-slate-500">
                      No businesses match the current filter.
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row) => {
                    const isChecked = validSelectedIds.includes(row.id);
                    const isSelectedOnMap = row.id === selectedPlaceId;
                    const primaryPhoneDigits = (row.phone ?? '').replace(/\D+/g, '');
                    const extraWebPhones = (row.enrichmentResult?.phones ?? []).filter((p) => {
                      const d = (p.normalized || p.raw).replace(/\D+/g, '');
                      return d.length >= 6 && d !== primaryPhoneDigits;
                    });
                    const emails = row.enrichmentResult?.emails ?? [];
                    const socials = row.enrichmentResult?.socials ?? [];

                    return (
                      <tr
                        key={row.id}
                        className={`transition-colors ${
                          isSelectedOnMap ? 'bg-blue-50/50' : 'hover:bg-slate-50/70'
                        }`}
                      >
                        <td className="py-3.5 pr-2 pl-4 sm:pl-5">
                          <input
                            type="checkbox"
                            disabled={!row.websiteUri || (!isChecked && validSelectedIds.length >= MAX_BATCH_URLS)}
                            checked={isChecked}
                            onChange={() => toggleRowSelection(row.id)}
                            aria-label={`Select ${row.displayName} website for scanning`}
                            className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 accent-blue-700 disabled:opacity-35"
                          />
                        </td>

                        <td className="py-3.5 pr-4 pl-1">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedPlaceId(row.id);
                              if (!showMap && mapsApiKey && row.location) setShowMap(true);
                            }}
                            className="text-left font-medium text-slate-900 hover:text-blue-700 focus-visible:outline-none focus-visible:underline"
                          >
                            {row.displayName}
                          </button>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                            <span className="inline-flex items-center gap-1">
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${CATEGORY_DOT_CLASS[row.category]}`}
                                aria-hidden="true"
                              />
                              <span>{row.categoryLabel}</span>
                            </span>
                            {row.rating !== null && (
                              <span className="inline-flex items-center gap-0.5 text-slate-600 tabular-nums">
                                <Star
                                  className="h-3 w-3 fill-amber-500 text-amber-500"
                                  aria-hidden="true"
                                />
                                {row.rating.toFixed(1)}
                                {row.userRatingCount !== null && (
                                  <span className="text-slate-400">({row.userRatingCount})</span>
                                )}
                              </span>
                            )}
                            {row.businessStatus === 'CLOSED_TEMPORARILY' && (
                              <span className="text-amber-700">Temporarily closed</span>
                            )}
                          </div>
                        </td>

                        <td className="max-w-[230px] px-3 py-3.5 text-xs leading-relaxed text-slate-600">
                          <div>{row.formattedAddress || '—'}</div>
                          {row.googleMapsUri && (
                            <a
                              href={safeExternalHref(row.googleMapsUri)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mt-1 inline-flex items-center gap-1 font-medium text-slate-500 hover:text-blue-700 hover:underline"
                            >
                              <span>Google Maps</span>
                              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                            </a>
                          )}
                        </td>

                        <td className="px-3 py-3.5 whitespace-nowrap">
                          {row.phone ? (
                            <div className="inline-flex items-center gap-1.5">
                              <a
                                href={safeExternalHref(`tel:${row.phone}`)}
                                className="font-mono text-xs text-slate-800 hover:text-blue-700 hover:underline"
                              >
                                {row.phone}
                              </a>
                              <button
                                type="button"
                                onClick={() => onCopyText(row.phone!, row.phone!)}
                                aria-label={`Copy phone number ${row.phone}`}
                                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                              >
                                <Copy className="h-3 w-3" aria-hidden="true" />
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                          {extraWebPhones.slice(0, 2).map((ep) => (
                            <div
                              key={ep.normalized || ep.raw}
                              className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-slate-500"
                            >
                              <span>{ep.normalized || ep.raw}</span>
                              <span className="font-sans text-[10px] text-slate-400">
                                {ep.method === 'whatsapp' ? 'WhatsApp' : 'Web'}
                              </span>
                            </div>
                          ))}
                        </td>

                        <td className="px-3 py-3.5">
                          {row.websiteUri ? (
                            <div className="space-y-1.5">
                              <a
                                href={safeExternalHref(row.websiteUri)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex max-w-[180px] items-center gap-1 font-mono text-xs text-blue-700 hover:underline"
                              >
                                <Globe className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                                <span className="truncate">{extractDomainLabel(row.websiteUri)}</span>
                              </a>
                              <div>
                                {row.enrichmentStatus === 'done' && row.enrichmentResult ? (
                                  <button
                                    type="button"
                                    onClick={() => onInspectPlace(row)}
                                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
                                  >
                                    <span>Inspect report</span>
                                    <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                                  </button>
                                ) : row.enrichmentStatus === 'scanning' ||
                                  row.enrichmentStatus === 'queued' ? (
                                  <span className="inline-flex items-center gap-1 text-xs text-blue-700">
                                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                                    <span>
                                      {row.enrichmentStatus === 'queued' ? 'Queued' : 'Scanning…'}
                                    </span>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={isEnriching}
                                    onClick={() => onScanSinglePlace(row)}
                                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-blue-700 hover:underline disabled:opacity-40"
                                  >
                                    {row.enrichmentStatus === 'error' ? (
                                      <>
                                        <RefreshCw className="h-3 w-3" aria-hidden="true" />
                                        <span>Retry scan</span>
                                      </>
                                    ) : (
                                      <span>Scan site</span>
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">No website</span>
                          )}
                        </td>

                        <td className="py-3.5 pr-5 pl-3">
                          {row.enrichmentStatus === 'done' ? (
                            <div className="space-y-1.5">
                              {emails.length > 0 ? (
                                <div className="space-y-0.5">
                                  {emails.slice(0, 3).map((email) => (
                                    <div
                                      key={email.value}
                                      className="flex items-center gap-1 font-mono text-xs text-slate-800"
                                    >
                                      <span className="truncate max-w-[210px]">{email.value}</span>
                                      <button
                                        type="button"
                                        onClick={() => onCopyText(email.value, email.value)}
                                        aria-label={`Copy email ${email.value}`}
                                        className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 shrink-0"
                                      >
                                        <Copy className="h-3 w-3" aria-hidden="true" />
                                      </button>
                                    </div>
                                  ))}
                                  {emails.length > 3 && (
                                    <button
                                      type="button"
                                      onClick={() => onInspectPlace(row)}
                                      className="text-[11px] font-medium text-blue-700 hover:underline"
                                    >
                                      +{emails.length - 3} more
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <div className="text-xs text-slate-400">No public email found</div>
                              )}

                              {socials.length > 0 && (
                                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                                  {socials.slice(0, 4).map((social) => (
                                    <a
                                      key={social.url}
                                      href={safeExternalHref(social.url)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-blue-700 hover:underline"
                                    >
                                      {social.platformLabel}
                                    </a>
                                  ))}
                                  {socials.length > 4 && (
                                    <button
                                      type="button"
                                      onClick={() => onInspectPlace(row)}
                                      className="text-[11px] text-slate-500 hover:underline"
                                    >
                                      +{socials.length - 4}
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          ) : row.enrichmentStatus === 'error' ? (
                            <p className="max-w-[220px] truncate text-xs text-red-700" title={row.enrichmentError}>
                              {row.enrichmentError || 'Could not scan website'}
                            </p>
                          ) : row.enrichmentStatus === 'scanning' ? (
                            <span className="text-xs text-slate-500">Reading pages…</span>
                          ) : row.enrichmentStatus === 'queued' ? (
                            <span className="text-xs text-slate-400">Waiting in queue…</span>
                          ) : row.enrichmentStatus === 'idle' ? (
                            <span className="text-xs text-slate-400">Click Scan site to extract</span>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          {nextPageToken && searchedCategories.length === 1 && (
            <div className="flex items-center justify-center border-t border-slate-100 bg-slate-50/50 px-4 py-3">
              <button
                type="button"
                disabled={isLoadingMore}
                onClick={onLoadMore}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {isLoadingMore ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>Loading more…</span>
                  </>
                ) : (
                  <span>Load more results</span>
                )}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Required Attribution & Compliance Note */}
      <p className="text-[11px] leading-relaxed text-slate-500">
        Business listings powered by Google Maps Platform (live results, not stored). Subject to{' '}
        <a
          href="https://maps.google.com/help/terms_maps/?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
          target="_blank"
          rel="noopener noreferrer"
          className="underline hover:text-slate-700"
        >
          Google Maps Terms
        </a>{' '}
        and{' '}
        <a
          href="https://policies.google.com/privacy?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
          target="_blank"
          rel="noopener noreferrer"
          className="underline hover:text-slate-700"
        >
          Google Privacy Policy
        </a>
        . Emails and social links are extracted from each business&apos;s public website; CSV export contains only scanned website contacts and Place ID references.
      </p>
    </motion.section>
  );
}
