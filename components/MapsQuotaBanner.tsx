'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

const QUOTA_EVENT_NAME = 'gmp-quota-exceeded';

declare global {
  interface Window {
    gm_authFailure?: () => void;
    __linkscopeGmpQuotaInstalled?: boolean;
  }
}

export function triggerMapsQuotaBanner(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(QUOTA_EVENT_NAME));
  }
}

/**
 * Top-level Google Maps Platform quota notice listener.
 * Listens for Maps JS auth/tile quota failures and REST 429 RESOURCE_EXHAUSTED events.
 */
export function MapsQuotaBanner() {
  const [quotaReached, setQuotaReached] = useState(false);

  useEffect(() => {
    const handleQuotaEvent = () => {
      setQuotaReached(true);
    };
    window.addEventListener(QUOTA_EVENT_NAME, handleQuotaEvent);

    const previousAuthFailure = window.gm_authFailure;
    window.gm_authFailure = () => {
      triggerMapsQuotaBanner();
      if (typeof previousAuthFailure === 'function') {
        previousAuthFailure();
      }
    };

    let restoredConsole = false;
    const origError = console.error;
    if (!window.__linkscopeGmpQuotaInstalled) {
      window.__linkscopeGmpQuotaInstalled = true;
      console.error = (...args: unknown[]) => {
        origError.apply(console, args);
        const msg = args.map((a) => String(a)).join(' ');
        if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
          triggerMapsQuotaBanner();
        }
      };
    }

    return () => {
      window.removeEventListener(QUOTA_EVENT_NAME, handleQuotaEvent);
      window.gm_authFailure = previousAuthFailure;
      if (window.__linkscopeGmpQuotaInstalled && !restoredConsole) {
        console.error = origError;
        window.__linkscopeGmpQuotaInstalled = false;
        restoredConsole = true;
      }
    };
  }, []);

  if (!quotaReached) return null;

  return (
    <div
      role="alert"
      className="sticky top-0 z-50 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-xs text-amber-900 shadow-sm md:text-sm"
    >
      <div className="mx-auto flex max-w-6xl items-center justify-center gap-3">
        <span>
          Google Maps Platform quota reached. If you are the app owner, visit{' '}
          <a
            href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-amber-950 underline hover:text-amber-800"
          >
            maps developer site
          </a>{' '}
          for instructions to update your account.
        </span>
        <button
          type="button"
          onClick={() => setQuotaReached(false)}
          aria-label="Dismiss Google Maps quota notice"
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-amber-800 hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
