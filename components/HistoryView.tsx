'use client';

import { ArrowUpRight, Clock, Trash2 } from 'lucide-react';
import { formatDuration, formatShortDate } from '@/lib/client-utils';
import type { ScrapeResult } from '@/lib/types';

interface HistoryViewProps {
  history: ScrapeResult[];
  activeId: string | null;
  storageMode: 'database' | 'local';
  onOpenReport: (report: ScrapeResult) => void;
  onDeleteReport: (id: string) => void;
  onClearAll: () => void;
  onStartNew: () => void;
}

export function HistoryView({
  history,
  activeId,
  storageMode,
  onOpenReport,
  onDeleteReport,
  onClearAll,
  onStartNew,
}: HistoryViewProps) {
  return (
    <section aria-label="Saved scrape history" className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
            Scan history
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {storageMode === 'database'
              ? 'Previous reports saved in Neon PostgreSQL. Click any domain to inspect or export it again.'
              : 'Previous reports saved locally in your browser. Click any domain to inspect or export it again.'}
          </p>
        </div>

        {history.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 whitespace-nowrap shrink-0 hover:bg-red-50 hover:border-red-200 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clear history</span>
          </button>
        )}
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        {history.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <Clock className="mx-auto h-7 w-7 text-slate-300" aria-hidden="true" />
            <h2 className="mt-3 font-display text-base font-semibold text-slate-900">
              No saved scans yet
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Scrape a website or load the sample report to keep it handy here.
            </p>
            <button
              type="button"
              onClick={onStartNew}
              className="mt-5 inline-flex items-center rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
            >
              Go to Scraper
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 pr-4 pl-5">Website</th>
                  <th className="px-3 py-3 text-right">Emails</th>
                  <th className="px-3 py-3 text-right">Phones</th>
                  <th className="px-3 py-3 text-right">Socials</th>
                  <th className="px-3 py-3 text-right">Links</th>
                  <th className="px-3 py-3">Date</th>
                  <th className="py-3 pr-5 pl-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((item) => {
                  const isActive = item.id === activeId;
                  return (
                    <tr
                      key={item.id}
                      className={`transition-colors hover:bg-slate-50 ${
                        isActive ? 'bg-blue-50/40' : ''
                      }`}
                    >
                      <td className="py-3 pr-4 pl-5">
                        <button
                          type="button"
                          onClick={() => onOpenReport(item)}
                          className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-sm"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-sm font-medium text-slate-900 hover:text-blue-700">
                              {item.domain}
                            </span>
                            {item.isSample && (
                              <span className="text-xs text-blue-700">Sample</span>
                            )}
                          </div>
                          <div className="mt-0.5 max-w-xs truncate text-xs text-slate-500">
                            {item.siteTitle}
                          </div>
                        </button>
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {item.summary.totalEmails}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {item.summary.totalPhones}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {item.summary.socialProfiles}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {item.links.length}
                      </td>
                      <td className="px-3 py-3 text-xs text-slate-500 whitespace-nowrap tabular-nums">
                        {formatShortDate(item.scrapedAt)} · {formatDuration(item.durationMs)}
                      </td>
                      <td className="py-2.5 pr-5 pl-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenReport(item)}
                            aria-label={`Open report for ${item.domain}`}
                            className="inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-medium text-blue-700 hover:bg-blue-50"
                          >
                            <span>Open</span>
                            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteReport(item.id)}
                            aria-label={`Delete report for ${item.domain}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
