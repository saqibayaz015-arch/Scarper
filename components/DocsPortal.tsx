'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import type { SerializedEndpointDoc } from '@/lib/docs-catalog';

const ApiDocsView = dynamic(
  () => import('./ApiDocsView').then((mod) => mod.ApiDocsView),
  {
    loading: () => (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Loading API documentation…
      </div>
    ),
  }
);

interface DocsContentPayload {
  endpoints: SerializedEndpointDoc[];
  openApiSpec: Record<string, unknown>;
}

interface DocsPortalProps {
  initialConfigured: boolean;
}

export function DocsPortal({ initialConfigured }: DocsPortalProps) {
  const [configured, setConfigured] = useState(initialConfigured);
  // Keep Bearer token strictly in React memory (never localStorage or sessionStorage).
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [docsContent, setDocsContent] = useState<DocsContentPayload | null>(null);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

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

  const loadAuthenticatedDocs = async (token: string): Promise<boolean> => {
    const res = await fetch('/api/docs/content', {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!res.ok) {
      setAuthToken(null);
      setDocsContent(null);
      setError('Session could not be verified. Please enter the password again.');
      return false;
    }
    const payload = (await res.json()) as DocsContentPayload;
    setAuthToken(token);
    setDocsContent(payload);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setError(null);
    return true;
  };

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmed = password.trim();
    if (trimmed.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (trimmed !== confirmPassword.trim()) {
      setError('Passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/docs/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: trimmed }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        error?: string;
      };

      if (res.status === 409) {
        setConfigured(true);
        setConfirmPassword('');
        setError('A password is already configured. Please sign in below.');
        return;
      }

      if (!res.ok || !data.token) {
        setError(data.error || 'Could not save password. Please try again.');
        return;
      }

      const loaded = await loadAuthenticatedDocs(data.token);
      setConfigured(true);
      if (loaded) {
        showToast('API docs password saved');
      } else {
        setPassword('');
        setConfirmPassword('');
      }
    } catch {
      setError('Network error while saving password. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmed = password.trim();
    if (!trimmed) {
      setError('Please enter the password.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/docs/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: trimmed }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        error?: string;
      };

      if (res.status === 409) {
        setConfigured(false);
        setError(null);
        return;
      }

      if (!res.ok || !data.token) {
        setError(data.error || 'Incorrect password. Please try again.');
        return;
      }

      const loaded = await loadAuthenticatedDocs(data.token);
      if (loaded) {
        showToast('API docs unlocked');
      }
    } catch {
      setError('Network error while verifying password. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLock = async () => {
    const tokenToRevoke = authToken;
    setAuthToken(null);
    setDocsContent(null);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setError(null);
    if (tokenToRevoke) {
      fetch('/api/docs/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenToRevoke}` },
      }).catch(() => {
        // Ignore transient disconnect on lock
      });
    }
    showToast('API docs locked');
  };

  const handleSessionExpired = () => {
    setAuthToken(null);
    setDocsContent(null);
    setError('Your session expired. Please enter the password to unlock again.');
  };

  const isUnlocked = Boolean(authToken && docsContent);

  return (
    <div className="flex min-h-screen flex-col bg-[#f7f8fa]">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap sm:text-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-sm"
            >
              LinkScope
            </Link>
            <span aria-hidden="true" className="text-slate-300">
              /
            </span>
            <span className="truncate font-mono text-xs font-medium text-slate-600 sm:text-sm">
              docs
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Scraper</span>
            </Link>
            {isUnlocked && (
              <button
                type="button"
                onClick={handleLock}
                className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-700 focus-visible:ring-offset-2"
              >
                <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Lock docs</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-8 sm:px-6 lg:px-8">
        {isUnlocked && docsContent && authToken ? (
          <ApiDocsView
            endpoints={docsContent.endpoints}
            openApiSpec={docsContent.openApiSpec}
            authToken={authToken}
            onSessionExpired={handleSessionExpired}
            onCopyText={handleCopyText}
          />
        ) : (
          <div className="flex flex-1 items-center justify-center py-8">
            <motion.section
              key={configured ? 'unlock' : 'setup'}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              aria-label={configured ? 'Unlock API documentation' : 'Set API documentation password'}
              className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 sm:p-7"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-md bg-blue-50 text-blue-700">
                {configured ? (
                  <Lock className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                )}
              </div>

              <h1 className="mt-4 font-display text-xl font-semibold tracking-tight text-slate-900">
                {configured ? 'Protected API documentation' : 'Set API docs password'}
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                {configured
                  ? 'Enter the password to view LinkScope endpoints, OpenAPI schema, and the live request tester.'
                  : 'Create the password that protects /docs and the OpenAPI specification. Minimum 8 characters.'}
              </p>

              <form
                onSubmit={configured ? handleUnlockSubmit : handleSetupSubmit}
                className="mt-5 space-y-4"
                noValidate
              >
                <div>
                  <label
                    htmlFor="docs-password"
                    className="block text-xs font-medium text-slate-700"
                  >
                    {configured ? 'Password' : 'New password'}
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="docs-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={configured ? 'current-password' : 'new-password'}
                      autoFocus
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (error) setError(null);
                      }}
                      disabled={isSubmitting}
                      aria-invalid={error ? 'true' : undefined}
                      aria-describedby={error ? 'docs-auth-error' : undefined}
                      placeholder={configured ? 'Enter password' : 'At least 8 characters'}
                      className="h-11 w-full rounded-md border border-slate-300 bg-white pr-10 pl-3.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20 disabled:bg-slate-50"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute top-1/2 right-2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {!configured && (
                  <div>
                    <label
                      htmlFor="docs-password-confirm"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Confirm password
                    </label>
                    <input
                      id="docs-password-confirm"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        if (error) setError(null);
                      }}
                      disabled={isSubmitting}
                      placeholder="Re-enter password"
                      className="mt-1.5 h-11 w-full rounded-md border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20 disabled:bg-slate-50"
                    />
                  </div>
                )}

                {error && (
                  <div
                    id="docs-auth-error"
                    role="alert"
                    className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-700" aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-blue-700 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-blue-700/70"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
                      <span>{configured ? 'Verifying…' : 'Saving…'}</span>
                    </>
                  ) : (
                    <span>{configured ? 'Unlock API Docs' : 'Save & Unlock Docs'}</span>
                  )}
                </button>
              </form>

              {!configured && (
                <p className="mt-4 border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-500">
                  For permanent protection across deployments, set <code className="font-mono text-slate-700">DOCS_PASSWORD</code> in your environment secrets. It always takes precedence over this setup form.
                </p>
              )}
            </motion.section>
          </div>
        )}
      </main>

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
