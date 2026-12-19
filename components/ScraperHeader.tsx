'use client';

import { Download, FileJson } from 'lucide-react';

export type WorkspaceView = 'scraper' | 'history' | 'docs';

interface ScraperHeaderProps {
  activeView: WorkspaceView;
  onChangeView: (view: WorkspaceView) => void;
  hasResult: boolean;
  historyCount: number;
  onPrimaryAction: () => void;
}

export function ScraperHeader({
  activeView,
  onChangeView,
  hasResult,
  historyCount,
  onPrimaryAction,
}: ScraperHeaderProps) {
  const navItems: Array<{ id: WorkspaceView; label: string; mobileLabel?: string }> = [
    { id: 'scraper', label: 'Scraper' },
    { id: 'history', label: historyCount > 0 ? `History (${historyCount})` : 'History' },
    { id: 'docs', label: 'API Docs', mobileLabel: 'Docs' },
  ];

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:gap-6 sm:px-6 md:gap-8 lg:px-8">
        <button
          type="button"
          onClick={() => onChangeView('scraper')}
          className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 sm:text-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 rounded-sm"
        >
          LinkScope
        </button>

        <nav aria-label="Primary" className="flex items-center gap-4 sm:gap-6 md:gap-7">
          {navItems.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeView(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors sm:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 rounded-sm ${
                  active ? 'text-slate-900' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {item.mobileLabel ? (
                  <>
                    <span className="sm:hidden">{item.mobileLabel}</span>
                    <span className="hidden sm:inline">{item.label}</span>
                  </>
                ) : (
                  item.label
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
        </nav>

        <button
          type="button"
          onClick={onPrimaryAction}
          aria-label={hasResult ? 'Export CSV' : 'Load Sample'}
          className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-2.5 py-2 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-blue-800 sm:gap-2 sm:px-4 sm:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
        >
          {hasResult ? (
            <>
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Export CSV</span>
            </>
          ) : (
            <>
              <FileJson className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Load Sample</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
}
