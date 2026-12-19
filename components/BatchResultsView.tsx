'use client';

import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Loader2,
  Zap,
} from 'lucide-react';
import { summarizeBatch } from '@/lib/batch-utils';
import { formatDuration } from '@/lib/client-utils';
import type { BatchItemResult } from '@/lib/types';

interface BatchResultsViewProps {
  items: BatchItemResult[];
  isRunning: boolean;
  totalDurationMs: number;
  onInspectItem: (item: BatchItemResult) => void;
  onExportCsv: () => void;
  onExportJson: () => void;
  onCopyAllEmails: () => void;
  onCopyAllPhones: () => void;
}

export function BatchResultsView({
  items,
  isRunning,
  totalDurationMs,
  onInspectItem,
  onExportCsv,
  onExportJson,
  onCopyAllEmails,
  onCopyAllPhones,
}: BatchResultsViewProps) {
  const summary = summarizeBatch(items, totalDurationMs);
  const progressRatio = summary.total > 0 ? summary.completed / summary.total : 0;

  return (
    <motion.section
      aria-label="Multiple website batch scrape results"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-6"
    >
      {/* Batch Header + Combined Actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="tabular-nums">
              {summary.completed} / {summary.total} websites completed
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {summary.succeeded} succeeded · {summary.failed} failed
            </span>
            {summary.cachedCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums text-blue-700">
                  {summary.cachedCount} served from cache
                </span>
              </>
            )}
            {!isRunning && totalDurationMs > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{formatDuration(totalDurationMs)}</span>
              </>
            )}
          </div>
          <h2 className="mt-1 font-display text-xl font-semibold tracking-tight text-slate-900">
            {isRunning ? 'Streaming batch results…' : 'Batch scrape report'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {summary.totalEmails > 0 && (
            <button
              type="button"
              onClick={onCopyAllEmails}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50"
            >
              <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Copy emails</span>
            </button>
          )}
          {summary.totalPhones > 0 && (
            <button
              type="button"
              onClick={onCopyAllPhones}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50"
            >
              <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Copy phones</span>
            </button>
          )}
          <button
            type="button"
            disabled={summary.completed === 0}
            onClick={onExportJson}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>All JSON</span>
          </button>
          <button
            type="button"
            disabled={summary.completed === 0}
            onClick={onExportCsv}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>All CSV</span>
          </button>
        </div>
      </div>

      {/* Live Compositor Progress Bar */}
      {isRunning && (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200" aria-hidden="true">
          <div
            className="h-full origin-left bg-blue-700 transition-transform duration-200 ease-out"
            style={{ transform: `scaleX(${Math.max(0.06, progressRatio)})` }}
          />
        </div>
      )}

      {/* 4-Column Aggregate Metric Strip */}
      <div className="grid grid-cols-2 divide-x divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-white lg:grid-cols-4 lg:divide-y-0">
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Websites</div>
          <div className="mt-1 font-display text-2xl font-semibold text-slate-900 tabular-nums">
            {summary.total}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {summary.succeeded} done · {summary.failed} failed
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Total emails</div>
          <div className="mt-1 font-display text-2xl font-semibold text-slate-900 tabular-nums">
            {summary.totalEmails}
          </div>
          <div className="mt-1 text-xs text-slate-500">Across completed sites</div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Total phones</div>
          <div className="mt-1 font-display text-2xl font-semibold text-slate-900 tabular-nums">
            {summary.totalPhones}
          </div>
          <div className="mt-1 text-xs text-slate-500">Normalized &amp; WhatsApp</div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs font-medium text-slate-500">Social profiles</div>
          <div className="mt-1 font-display text-2xl font-semibold text-slate-900 tabular-nums">
            {summary.totalSocials}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {summary.totalLinks} total links
          </div>
        </div>
      </div>

      {/* Per-Website Results Table */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-3 pr-4 pl-5">Website</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3 text-right">Emails</th>
                <th className="px-3 py-3 text-right">Phones</th>
                <th className="px-3 py-3 text-right">Socials</th>
                <th className="px-3 py-3 text-right">Links</th>
                <th className="px-3 py-3 text-right">Time</th>
                <th className="py-3 pr-5 pl-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => (
                <tr key={`${item.index}-${item.url}`} className="hover:bg-slate-50/70">
                  <td className="py-3 pr-4 pl-5">
                    <div className="font-mono text-sm font-medium text-slate-900">
                      {item.domain}
                    </div>
                    {item.error ? (
                      <p className="mt-0.5 max-w-sm truncate text-xs text-red-700">{item.error}</p>
                    ) : item.result ? (
                      <p className="mt-0.5 max-w-sm truncate text-xs text-slate-500">
                        {item.result.siteTitle}
                      </p>
                    ) : (
                      <p className="mt-0.5 max-w-sm truncate font-mono text-xs text-slate-400">
                        {item.url}
                      </p>
                    )}
                  </td>

                  <td className="px-3 py-3 whitespace-nowrap">
                    {item.status === 'done' && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                        {item.cached ? (
                          <>
                            <Zap className="h-3.5 w-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                            <span className="text-blue-700">Cached</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Done</span>
                          </>
                        )}
                      </span>
                    )}
                    {item.status === 'scanning' && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700">
                        <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
                        <span>Scanning</span>
                      </span>
                    )}
                    {item.status === 'queued' && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Queued</span>
                      </span>
                    )}
                    {item.status === 'error' && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Failed</span>
                      </span>
                    )}
                  </td>

                  <td className="px-3 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                    {item.result ? item.result.summary.totalEmails : '—'}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                    {item.result ? item.result.summary.totalPhones : '—'}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                    {item.result ? item.result.summary.socialProfiles : '—'}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                    {item.result ? item.result.links.length : '—'}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                    {typeof item.durationMs === 'number' ? formatDuration(item.durationMs) : '—'}
                  </td>
                  <td className="py-2.5 pr-5 pl-3 text-right">
                    {item.result ? (
                      <button
                        type="button"
                        onClick={() => onInspectItem(item)}
                        aria-label={`Inspect report for ${item.domain}`}
                        className="inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-medium text-blue-700 hover:bg-blue-50 whitespace-nowrap"
                      >
                        <span>Inspect</span>
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </motion.section>
  );
}
