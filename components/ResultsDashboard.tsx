'use client';

import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Link2,
  Mail,
  Phone,
  Search,
  Share2,
  ShieldAlert,
  MinusCircle,
} from 'lucide-react';
import {
  formatDuration,
  formatPathSnippet,
  formatShortDate,
  safeExternalHref,
} from '@/lib/client-utils';
import type { ScrapeEngineUsed, ScrapeResult, SocialScrapeStatus } from '@/lib/types';

export type ResultTab = 'overview' | 'emails' | 'phones' | 'socials' | 'links';

interface ResultsDashboardProps {
  result: ScrapeResult;
  onExportCsv: () => void;
  onExportJson: () => void;
  onCopyText: (text: string, label: string) => void;
}

function formatEngineLabel(engine: ScrapeEngineUsed): string {
  if (engine === 'fastapi-playwright') return 'Playwright JS';
  if (engine === 'fastapi-http') return 'FastAPI HTTP';
  return 'Fast HTTP';
}

function StatusLabel({ status }: { status: SocialScrapeStatus }) {
  if (status === 'extracted') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Extracted
      </span>
    );
  }
  if (status === 'restricted') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
        <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Restricted
      </span>
    );
  }
  if (status === 'error') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        Error
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 whitespace-nowrap">
      <MinusCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      Skipped
    </span>
  );
}

function CopyIconButton({
  value,
  label,
  copiedKey,
  onCopy,
}: {
  value: string;
  label: string;
  copiedKey: string | null;
  onCopy: (key: string, val: string) => void;
}) {
  const isCopied = copiedKey === value;
  return (
    <button
      type="button"
      onClick={() => onCopy(value, value)}
      aria-label={`Copy ${label}`}
      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
    >
      {isCopied ? (
        <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
      ) : (
        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
      )}
    </button>
  );
}

export function ResultsDashboard({
  result,
  onExportCsv,
  onExportJson,
  onCopyText,
}: ResultsDashboardProps) {
  const [activeTab, setActiveTab] = useState<ResultTab>('overview');
  const [searchQuery, setSearchQuery] = useState('');
  const [linkFilter, setLinkFilter] = useState<'all' | 'internal' | 'external'>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'website' | 'social'>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleRowCopy = (key: string, val: string) => {
    setCopiedKey(key);
    onCopyText(val, val);
    window.setTimeout(() => {
      setCopiedKey((current) => (current === key ? null : current));
    }, 1500);
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredEmails = useMemo(() => {
    return result.emails.filter((item) => {
      if (sourceFilter !== 'all' && item.context !== sourceFilter) return false;
      if (!normalizedQuery) return true;
      return (
        item.value.toLowerCase().includes(normalizedQuery) ||
        item.sourceUrl.toLowerCase().includes(normalizedQuery) ||
        (item.platform?.toLowerCase().includes(normalizedQuery) ?? false)
      );
    });
  }, [result.emails, sourceFilter, normalizedQuery]);

  const filteredPhones = useMemo(() => {
    return result.phones.filter((item) => {
      if (sourceFilter !== 'all' && item.context !== sourceFilter) return false;
      if (!normalizedQuery) return true;
      return (
        item.raw.toLowerCase().includes(normalizedQuery) ||
        item.normalized.toLowerCase().includes(normalizedQuery) ||
        item.sourceUrl.toLowerCase().includes(normalizedQuery) ||
        (item.platform?.toLowerCase().includes(normalizedQuery) ?? false)
      );
    });
  }, [result.phones, sourceFilter, normalizedQuery]);

  const filteredSocials = useMemo(() => {
    if (!normalizedQuery) return result.socials;
    return result.socials.filter((s) => {
      return (
        s.platformLabel.toLowerCase().includes(normalizedQuery) ||
        s.handle.toLowerCase().includes(normalizedQuery) ||
        s.url.toLowerCase().includes(normalizedQuery) ||
        (s.bio?.toLowerCase().includes(normalizedQuery) ?? false) ||
        s.emails.some((e) => e.toLowerCase().includes(normalizedQuery)) ||
        s.phones.some((p) => p.toLowerCase().includes(normalizedQuery))
      );
    });
  }, [result.socials, normalizedQuery]);

  const filteredLinks = useMemo(() => {
    return result.links.filter((link) => {
      if (linkFilter !== 'all' && link.type !== linkFilter) return false;
      if (!normalizedQuery) return true;
      return (
        link.url.toLowerCase().includes(normalizedQuery) ||
        link.text.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [result.links, linkFilter, normalizedQuery]);

  const tabs: Array<{ id: ResultTab; label: string; count?: number }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'emails', label: 'Emails', count: result.summary.totalEmails },
    { id: 'phones', label: 'Phones', count: result.summary.totalPhones },
    { id: 'socials', label: 'Social Media', count: result.summary.socialProfiles },
    { id: 'links', label: 'Links', count: result.links.length },
  ];

  const handleCopyAllEmails = () => {
    const list = result.emails.map((e) => e.value).join('\n');
    if (list) onCopyText(list, `${result.emails.length} emails`);
  };

  const handleCopyAllPhones = () => {
    const list = result.phones.map((p) => p.normalized).join('\n');
    if (list) onCopyText(list, `${result.phones.length} phone numbers`);
  };

  return (
    <motion.div
      key={result.id}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-6"
    >
      {/* Report Title & Quiet Metadata */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-mono text-slate-700">{result.domain}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{formatShortDate(result.scrapedAt)}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{formatDuration(result.durationMs)}</span>
            {result.engineUsed && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    result.engineUsed === 'fastapi-playwright'
                      ? 'font-medium text-blue-700'
                      : 'text-slate-600'
                  }
                >
                  {formatEngineLabel(result.engineUsed)}
                </span>
              </>
            )}
            {result.cached && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-emerald-700">Cached</span>
              </>
            )}
            {result.isSample && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-blue-700">Sample report</span>
              </>
            )}
          </div>
          <h2 className="mt-1 font-display text-xl font-semibold tracking-tight text-slate-900 truncate">
            {result.siteTitle || result.domain}
          </h2>
          {result.siteDescription && (
            <p className="mt-1 max-w-3xl text-sm text-slate-600 line-clamp-2">
              {result.siteDescription}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onExportJson}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 whitespace-nowrap shrink-0 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>JSON</span>
          </button>
          <button
            type="button"
            onClick={onExportCsv}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 whitespace-nowrap shrink-0 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* Warning Banner */}
      {result.warnings.length > 0 && (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <div className="space-y-1">
            {result.warnings.map((warning, idx) => (
              <p key={idx}>{warning}</p>
            ))}
          </div>
        </div>
      )}

      {/* 4-Column Metric Strip */}
      <div className="grid grid-cols-2 divide-x divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white lg:grid-cols-4 lg:divide-y-0">
        <button
          type="button"
          onClick={() => setActiveTab('emails')}
          className="flex flex-col items-start px-5 py-4 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600"
        >
          <span className="text-xs font-medium text-slate-500">Email addresses</span>
          <span className="mt-1 font-display text-2xl font-semibold text-slate-900 tabular-nums">
            {result.summary.totalEmails}
          </span>
          <span className="mt-1 text-xs text-slate-500 tabular-nums">
            {result.summary.websiteEmails} site · {result.summary.socialEmails} social
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('phones')}
          className="flex flex-col items-start px-5 py-4 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600"
        >
          <span className="text-xs font-medium text-slate-500">Phone numbers</span>
          <span className="mt-1 font-display text-2xl font-semibold text-slate-900 tabular-nums">
            {result.summary.totalPhones}
          </span>
          <span className="mt-1 text-xs text-slate-500 tabular-nums">
            {result.summary.websitePhones} site · {result.summary.socialPhones} social
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('socials')}
          className="flex flex-col items-start px-5 py-4 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600"
        >
          <span className="text-xs font-medium text-slate-500">Social profiles</span>
          <span className="mt-1 font-display text-2xl font-semibold text-slate-900 tabular-nums">
            {result.summary.socialProfiles}
          </span>
          <span className="mt-1 text-xs text-slate-500 tabular-nums">
            {result.summary.socialsExtracted} extracted · {result.summary.socialsRestricted} restricted
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('links')}
          className="flex flex-col items-start px-5 py-4 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600"
        >
          <span className="text-xs font-medium text-slate-500">Website links</span>
          <span className="mt-1 font-display text-2xl font-semibold text-slate-900 tabular-nums">
            {result.links.length}
          </span>
          <span className="mt-1 text-xs text-slate-500 tabular-nums">
            {result.summary.internalLinks} internal · {result.summary.externalLinks} external
          </span>
        </button>
      </div>

      {/* Tabbed Data Surface */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        {/* Tab Header + Filter Toolbar */}
        <div className="flex flex-col gap-3 border-b border-slate-200 px-4 pt-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div role="tablist" aria-label="Scrape result categories" className="flex items-center gap-1 overflow-x-auto pb-2 sm:pb-0">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => {
                    setActiveTab(tab.id);
                    setSearchQuery('');
                  }}
                  className={`relative inline-flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-t-sm ${
                    active ? 'text-blue-700' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>{tab.label}</span>
                  {typeof tab.count === 'number' && (
                    <span className="text-xs text-slate-400 tabular-nums">{tab.count}</span>
                  )}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute right-0 bottom-0 left-0 h-0.5 bg-blue-700"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {activeTab !== 'overview' && (
            <div className="flex items-center gap-2 pb-3 sm:pb-2">
              <div className="relative flex-1 sm:w-56 sm:flex-initial">
                <label htmlFor="result-filter-input" className="sr-only">
                  Filter results
                </label>
                <Search
                  className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="result-filter-input"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter rows…"
                  className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                />
              </div>

              {activeTab === 'emails' && result.emails.length > 0 && (
                <button
                  type="button"
                  onClick={handleCopyAllEmails}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 hover:bg-slate-50"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy all</span>
                </button>
              )}
              {activeTab === 'phones' && result.phones.length > 0 && (
                <button
                  type="button"
                  onClick={handleCopyAllPhones}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 hover:bg-slate-50"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy all</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Sub-filter bar for Emails / Phones / Links */}
        {(activeTab === 'emails' || activeTab === 'phones') && (
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/60 px-4 py-2 sm:px-5">
            <div className="inline-flex items-center gap-1 rounded-md bg-slate-200/70 p-0.5">
              {(['all', 'website', 'social'] as const).map((src) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => setSourceFilter(src)}
                  className={`rounded px-2.5 py-1 text-xs font-medium capitalize whitespace-nowrap transition-colors ${
                    sourceFilter === src
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {src === 'all' ? 'All sources' : src}
                </button>
              ))}
            </div>
            <span className="text-xs text-slate-500 tabular-nums">
              {activeTab === 'emails' ? filteredEmails.length : filteredPhones.length} shown
            </span>
          </div>
        )}

        {activeTab === 'links' && (
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/60 px-4 py-2 sm:px-5">
            <div className="inline-flex items-center gap-1 rounded-md bg-slate-200/70 p-0.5">
              {(['all', 'internal', 'external'] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setLinkFilter(type)}
                  className={`rounded px-2.5 py-1 text-xs font-medium capitalize whitespace-nowrap transition-colors ${
                    linkFilter === type
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {type === 'all' ? 'All links' : type}
                </button>
              ))}
            </div>
            <span className="text-xs text-slate-500 tabular-nums">
              {filteredLinks.length} shown
            </span>
          </div>
        )}

        {/* OVERVIEW TAB */}
        {activeTab === 'overview' && (
          <div className="divide-y divide-slate-200">
            <div className="grid grid-cols-1 divide-y divide-slate-200 lg:grid-cols-2 lg:divide-x lg:divide-y-0">
              {/* Quick Emails & Phones */}
              <div className="p-5">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Top contacts discovered
                  </h3>
                  <button
                    type="button"
                    onClick={() => setActiveTab('emails')}
                    className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
                  >
                    View all
                  </button>
                </div>

                {result.emails.length === 0 && result.phones.length === 0 ? (
                  <p className="mt-4 text-sm text-slate-500">
                    No email addresses or phone numbers were found in the HTML response.
                  </p>
                ) : (
                  <ul className="mt-3 divide-y divide-slate-100">
                    {result.emails.slice(0, 4).map((email) => (
                      <li
                        key={email.value}
                        className="flex items-center justify-between gap-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                            <span className="truncate font-mono text-sm text-slate-900">
                              {email.value}
                            </span>
                          </div>
                          <p className="mt-0.5 pl-5.5 text-xs text-slate-500">
                            {email.context === 'social' && email.platform
                              ? `From ${email.platform}`
                              : 'Website'}{' '}
                            · {email.method}
                          </p>
                        </div>
                        <CopyIconButton
                          value={email.value}
                          label={email.value}
                          copiedKey={copiedKey}
                          onCopy={handleRowCopy}
                        />
                      </li>
                    ))}
                    {result.phones.slice(0, 3).map((phone) => (
                      <li
                        key={phone.normalized}
                        className="flex items-center justify-between gap-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                            <span className="truncate font-mono text-sm text-slate-900 tabular-nums">
                              {phone.raw}
                            </span>
                          </div>
                          <p className="mt-0.5 pl-5.5 text-xs text-slate-500">
                            {phone.context === 'social' && phone.platform
                              ? `From ${phone.platform}`
                              : 'Website'}{' '}
                            · {phone.method}
                          </p>
                        </div>
                        <CopyIconButton
                          value={phone.normalized}
                          label={phone.raw}
                          copiedKey={copiedKey}
                          onCopy={handleRowCopy}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Quick Social Profiles */}
              <div className="p-5">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Social media platforms
                  </h3>
                  <button
                    type="button"
                    onClick={() => setActiveTab('socials')}
                    className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
                  >
                    Inspect details
                  </button>
                </div>

                {result.socials.length === 0 ? (
                  <p className="mt-4 text-sm text-slate-500">
                    No social media profile links were detected on the crawled pages.
                  </p>
                ) : (
                  <ul className="mt-3 divide-y divide-slate-100">
                    {result.socials.slice(0, 6).map((social) => (
                      <li
                        key={social.url}
                        className="flex items-center justify-between gap-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-sm">
                            <span className="font-medium text-slate-900 whitespace-nowrap">
                              {social.platformLabel}
                            </span>
                            <span className="truncate font-mono text-xs text-slate-500">
                              {social.handle}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                            {social.emails.length} email · {social.phones.length} phone ·{' '}
                            {social.externalLinks.length} links
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <StatusLabel status={social.status} />
                          <a
                            href={safeExternalHref(social.url)}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Open ${social.platformLabel} profile`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {/* Crawled Pages Table */}
            <div className="p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Pages crawled ({result.pages.length})
              </h3>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[600px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                      <th className="py-2 pr-4">Page URL</th>
                      <th className="px-3 py-2 text-right">Status</th>
                      <th className="px-3 py-2 text-right">Emails</th>
                      <th className="px-3 py-2 text-right">Phones</th>
                      <th className="py-2 pl-3 text-right">Links</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {result.pages.map((page) => (
                      <tr key={page.url} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pr-4">
                          <div className="max-w-md truncate font-mono text-xs text-slate-900">
                            {page.url}
                          </div>
                          {page.error ? (
                            <p className="mt-0.5 text-xs text-red-700">{page.error}</p>
                          ) : (
                            <p className="mt-0.5 max-w-md truncate text-xs text-slate-500">
                              {page.title}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums">
                          <span className={page.ok ? 'text-emerald-700' : 'text-red-700'}>
                            {page.status || 'ERR'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs text-slate-700 tabular-nums">
                          {page.emailsFound}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs text-slate-700 tabular-nums">
                          {page.phonesFound}
                        </td>
                        <td className="py-2.5 pl-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                          {page.linksFound}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* EMAILS TAB */}
        {activeTab === 'emails' && (
          <div className="overflow-x-auto">
            {filteredEmails.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <Mail className="mx-auto h-6 w-6 text-slate-300" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium text-slate-700">No matching email addresses</p>
                <p className="mt-1 text-xs text-slate-500">
                  {result.emails.length === 0
                    ? 'Try enabling subpage crawling to scan contact and about pages.'
                    : 'Clear the search filter or switch source filter to see all extracted emails.'}
                </p>
              </div>
            ) : (
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-2.5 pr-4 pl-5">Email address</th>
                    <th className="px-3 py-2.5">Source</th>
                    <th className="px-3 py-2.5">Method</th>
                    <th className="px-3 py-2.5">Found on</th>
                    <th className="py-2.5 pr-4 pl-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEmails.map((email) => (
                    <tr key={`${email.value}-${email.sourceUrl}`} className="hover:bg-slate-50/70">
                      <td className="py-2.5 pr-4 pl-5">
                        <a
                          href={safeExternalHref(`mailto:${email.value}`)}
                          className="font-mono text-sm text-slate-900 hover:text-blue-700 hover:underline"
                        >
                          {email.value}
                        </a>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-600 capitalize whitespace-nowrap">
                        {email.context === 'social' && email.platform
                          ? `${email.platform} (social)`
                          : 'Website'}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs text-slate-500 whitespace-nowrap">
                        {email.method}
                      </td>
                      <td className="px-3 py-2.5">
                        <a
                          href={safeExternalHref(email.sourceUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block max-w-xs truncate font-mono text-xs text-slate-500 hover:text-slate-900 hover:underline"
                        >
                          {formatPathSnippet(email.sourceUrl)}
                        </a>
                      </td>
                      <td className="py-2 pr-4 pl-2 text-right">
                        <CopyIconButton
                          value={email.value}
                          label={email.value}
                          copiedKey={copiedKey}
                          onCopy={handleRowCopy}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* PHONES TAB */}
        {activeTab === 'phones' && (
          <div className="overflow-x-auto">
            {filteredPhones.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <Phone className="mx-auto h-6 w-6 text-slate-300" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium text-slate-700">No matching phone numbers</p>
                <p className="mt-1 text-xs text-slate-500">
                  {result.phones.length === 0
                    ? 'No tel:, WhatsApp, JSON-LD, or formatted phone numbers appeared on these pages.'
                    : 'Clear the search filter or change source filter to view all phone numbers.'}
                </p>
              </div>
            ) : (
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-2.5 pr-4 pl-5">Phone number</th>
                    <th className="px-3 py-2.5">Normalized</th>
                    <th className="px-3 py-2.5">Source</th>
                    <th className="px-3 py-2.5">Method</th>
                    <th className="px-3 py-2.5">Found on</th>
                    <th className="py-2.5 pr-4 pl-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPhones.map((phone) => (
                    <tr key={`${phone.normalized}-${phone.sourceUrl}`} className="hover:bg-slate-50/70">
                      <td className="py-2.5 pr-4 pl-5">
                        <a
                          href={safeExternalHref(`tel:${phone.normalized}`)}
                          className="font-mono text-sm text-slate-900 tabular-nums hover:text-blue-700 hover:underline"
                        >
                          {phone.raw}
                        </a>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {phone.normalized}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-600 capitalize whitespace-nowrap">
                        {phone.context === 'social' && phone.platform
                          ? `${phone.platform} (social)`
                          : 'Website'}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs text-slate-500 whitespace-nowrap">
                        {phone.method}
                      </td>
                      <td className="px-3 py-2.5">
                        <a
                          href={safeExternalHref(phone.sourceUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block max-w-xs truncate font-mono text-xs text-slate-500 hover:text-slate-900 hover:underline"
                        >
                          {formatPathSnippet(phone.sourceUrl)}
                        </a>
                      </td>
                      <td className="py-2 pr-4 pl-2 text-right">
                        <CopyIconButton
                          value={phone.normalized}
                          label={phone.raw}
                          copiedKey={copiedKey}
                          onCopy={handleRowCopy}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* SOCIAL MEDIA TAB */}
        {activeTab === 'socials' && (
          <div>
            {filteredSocials.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <Share2 className="mx-auto h-6 w-6 text-slate-300" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium text-slate-700">No social media profiles found</p>
                <p className="mt-1 text-xs text-slate-500">
                  No matching Facebook, Instagram, LinkedIn, X, YouTube, TikTok, or WhatsApp profiles were listed.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-200">
                {filteredSocials.map((social) => (
                  <li key={social.url} className="p-5 hover:bg-slate-50/40">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <h3 className="font-display text-base font-semibold text-slate-900">
                            {social.platformLabel}
                          </h3>
                          <span className="font-mono text-xs text-slate-500">{social.handle}</span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <StatusLabel status={social.status} />
                        </div>

                        <a
                          href={safeExternalHref(social.url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-flex max-w-full items-center gap-1 font-mono text-xs text-blue-700 hover:underline break-all"
                        >
                          <span>{social.url}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                        </a>

                        {social.bio && (
                          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600">
                            {social.bio}
                          </p>
                        )}

                        <p className="mt-1.5 text-xs text-slate-500">{social.statusNote}</p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <CopyIconButton
                          value={social.url}
                          label={`${social.platformLabel} link`}
                          copiedKey={copiedKey}
                          onCopy={handleRowCopy}
                        />
                      </div>
                    </div>

                    {/* Extracted Social Contacts */}
                    {(social.emails.length > 0 ||
                      social.phones.length > 0 ||
                      social.externalLinks.length > 0) && (
                      <div className="mt-4 grid grid-cols-1 gap-4 border-t border-slate-100 pt-3.5 md:grid-cols-3">
                        <div>
                          <div className="text-xs font-medium text-slate-500">
                            Emails ({social.emails.length})
                          </div>
                          {social.emails.length === 0 ? (
                            <p className="mt-1 text-xs text-slate-400">None listed</p>
                          ) : (
                            <ul className="mt-1 space-y-1">
                              {social.emails.map((email) => (
                                <li key={email} className="flex items-center justify-between gap-2">
                                  <a
                                    href={safeExternalHref(`mailto:${email}`)}
                                    className="truncate font-mono text-xs text-slate-900 hover:text-blue-700 hover:underline"
                                  >
                                    {email}
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => handleRowCopy(email, email)}
                                    aria-label={`Copy ${email}`}
                                    className="text-slate-400 hover:text-slate-900 shrink-0"
                                  >
                                    {copiedKey === email ? (
                                      <Check className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                                    ) : (
                                      <Copy className="h-3 w-3" aria-hidden="true" />
                                    )}
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div>
                          <div className="text-xs font-medium text-slate-500">
                            Phone numbers ({social.phones.length})
                          </div>
                          {social.phones.length === 0 ? (
                            <p className="mt-1 text-xs text-slate-400">None listed</p>
                          ) : (
                            <ul className="mt-1 space-y-1">
                              {social.phones.map((phone) => (
                                <li key={phone} className="flex items-center justify-between gap-2">
                                  <a
                                    href={safeExternalHref(`tel:${phone}`)}
                                    className="truncate font-mono text-xs text-slate-900 tabular-nums hover:text-blue-700 hover:underline"
                                  >
                                    {phone}
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => handleRowCopy(phone, phone)}
                                    aria-label={`Copy ${phone}`}
                                    className="text-slate-400 hover:text-slate-900 shrink-0"
                                  >
                                    {copiedKey === phone ? (
                                      <Check className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                                    ) : (
                                      <Copy className="h-3 w-3" aria-hidden="true" />
                                    )}
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div>
                          <div className="text-xs font-medium text-slate-500">
                            External links ({social.externalLinks.length})
                          </div>
                          {social.externalLinks.length === 0 ? (
                            <p className="mt-1 text-xs text-slate-400">None listed</p>
                          ) : (
                            <ul className="mt-1 space-y-1">
                              {social.externalLinks.slice(0, 4).map((ext) => (
                                <li key={ext}>
                                  <a
                                    href={safeExternalHref(ext)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="block truncate font-mono text-xs text-blue-700 hover:underline"
                                  >
                                    {ext}
                                  </a>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* LINKS TAB */}
        {activeTab === 'links' && (
          <div className="overflow-x-auto">
            {filteredLinks.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <Link2 className="mx-auto h-6 w-6 text-slate-300" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium text-slate-700">No matching links</p>
                <p className="mt-1 text-xs text-slate-500">
                  Try switching between Internal, External, or All links.
                </p>
              </div>
            ) : (
              <table className="w-full min-w-[640px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                    <th className="py-2.5 pr-4 pl-5">Anchor text &amp; URL</th>
                    <th className="px-3 py-2.5">Type</th>
                    <th className="px-3 py-2.5">Found on</th>
                    <th className="py-2.5 pr-4 pl-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLinks.map((link) => (
                    <tr key={link.url} className="hover:bg-slate-50/70">
                      <td className="py-2.5 pr-4 pl-5">
                        <a
                          href={safeExternalHref(link.url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-slate-900 hover:text-blue-700 hover:underline"
                        >
                          {link.text}
                        </a>
                        <div className="max-w-lg truncate font-mono text-xs text-slate-500">
                          {link.url}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-slate-600 capitalize whitespace-nowrap">
                        {link.type}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs text-slate-500 whitespace-nowrap">
                        {formatPathSnippet(link.sourceUrl)}
                      </td>
                      <td className="py-2 pr-4 pl-2 text-right">
                        <CopyIconButton
                          value={link.url}
                          label={link.url}
                          copiedKey={copiedKey}
                          onCopy={handleRowCopy}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </motion.div>
  );
}
