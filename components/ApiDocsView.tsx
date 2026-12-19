'use client';

import { useState } from 'react';
import { Check, Copy, Download, Lock, Play, ShieldCheck } from 'lucide-react';
import { downloadTextFile } from '@/lib/client-utils';
import type { HttpMethod, SerializedEndpointDoc } from '@/lib/docs-catalog';

const GROUPS: Array<SerializedEndpointDoc['group']> = [
  'Scraping',
  'History',
  'Health',
  'Specification',
];

function methodTextClass(method: HttpMethod): string {
  switch (method) {
    case 'POST':
      return 'text-blue-700';
    case 'GET':
      return 'text-emerald-700';
    case 'DELETE':
      return 'text-rose-700';
  }
}

function statusTextClass(code: number): string {
  if (code >= 200 && code < 300) return 'text-emerald-700';
  if (code >= 400 && code < 500) return 'text-amber-700';
  return 'text-rose-700';
}

interface TryResponseState {
  status: number;
  statusText: string;
  durationMs: number;
  headers: Array<{ key: string; value: string }>;
  body: string;
  error?: string;
}

async function executeTimedRequest(
  requestPath: string,
  init: RequestInit
): Promise<TryResponseState> {
  const startedAt = Date.now();
  try {
    const response = await fetch(requestPath, init);
    const durationMs = Math.max(1, Date.now() - startedAt);
    const text = await response.text();
    let formatted = text;
    try {
      formatted = JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      // leave plain text untouched
    }

    const interestingHeaders: Array<{ key: string; value: string }> = [];
    for (const name of ['content-type', 'x-engine', 'x-cache', 'x-db-saved', 'retry-after']) {
      const value = response.headers.get(name);
      if (value) interestingHeaders.push({ key: name, value });
    }

    return {
      status: response.status,
      statusText: response.statusText || (response.ok ? 'OK' : 'Error'),
      durationMs,
      headers: interestingHeaders,
      body: formatted,
    };
  } catch {
    return {
      status: 0,
      statusText: 'Network Error',
      durationMs: Math.max(1, Date.now() - startedAt),
      headers: [],
      body: '',
      error: 'Could not reach the API endpoint.',
    };
  }
}

export interface ApiDocsViewProps {
  endpoints: SerializedEndpointDoc[];
  openApiSpec: Record<string, unknown>;
  authToken: string;
  onSessionExpired: () => void;
  onCopyText: (text: string, label: string) => void;
}

export function ApiDocsView({
  endpoints,
  openApiSpec,
  authToken,
  onSessionExpired,
  onCopyText,
}: ApiDocsViewProps) {
  const [selectedId, setSelectedId] = useState<string>(endpoints[0]?.id ?? '');
  const [codeLang, setCodeLang] = useState<'curl' | 'js'>('curl');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [bodyDrafts, setBodyDrafts] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const ep of endpoints) {
      if (ep.defaultBody) initial[ep.id] = ep.defaultBody;
    }
    return initial;
  });
  const [pathDrafts, setPathDrafts] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const ep of endpoints) {
      if (ep.defaultPathParam) initial[ep.id] = ep.defaultPathParam;
    }
    return initial;
  });
  const [confirmClear, setConfirmClear] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [tryResults, setTryResults] = useState<Record<string, TryResponseState>>({});

  const endpoint = endpoints.find((ep) => ep.id === selectedId) ?? endpoints[0];
  if (!endpoint) return null;

  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://your-host.example';

  const markCopied = (key: string, text: string, label: string) => {
    onCopyText(text, label);
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((current) => (current === key ? null : current));
    }, 1800);
  };

  const handleDownloadSpec = () => {
    downloadTextFile(
      JSON.stringify(openApiSpec, null, 2),
      'linkscope-openapi.json',
      'application/json'
    );
  };

  const handleCopySpec = () => {
    markCopied('openapi-json', JSON.stringify(openApiSpec, null, 2), 'OpenAPI JSON');
  };

  const handleSelectEndpoint = (id: string) => {
    setSelectedId(id);
    setConfirmClear(false);
  };

  const handleSendTryRequest = async () => {
    if (endpoint.requiresConfirm && !confirmClear) {
      setConfirmClear(true);
      return;
    }

    let requestPath = endpoint.tryPath ?? endpoint.path;
    if (endpoint.id === 'history-delete-one') {
      const idValue = (pathDrafts[endpoint.id] ?? '').trim();
      if (!idValue) {
        setTryResults((prev) => ({
          ...prev,
          [endpoint.id]: {
            status: 0,
            statusText: 'Validation',
            durationMs: 0,
            headers: [],
            body: '',
            error: 'Please enter a report UUID before sending the request.',
          },
        }));
        return;
      }
      requestPath = `/api/history/${encodeURIComponent(idValue)}`;
    }

    // Strict same-origin guard: only /api/* routes are permitted
    if (!requestPath.startsWith('/api/')) return;

    const headers: Record<string, string> = {};
    if (endpoint.requiresDocsAuth) {
      headers.Authorization = `Bearer ${authToken}`;
    }

    const init: RequestInit = { method: endpoint.method, headers };
    if (endpoint.method === 'POST') {
      const rawBody = bodyDrafts[endpoint.id] ?? '{}';
      try {
        JSON.parse(rawBody);
      } catch {
        setTryResults((prev) => ({
          ...prev,
          [endpoint.id]: {
            status: 0,
            statusText: 'Invalid JSON',
            durationMs: 0,
            headers: [],
            body: '',
            error: 'Request body must be valid JSON.',
          },
        }));
        return;
      }
      headers['Content-Type'] = 'application/json';
      init.body = rawBody;
    }

    setIsSending(true);
    setConfirmClear(false);
    const result = await executeTimedRequest(requestPath, init);
    if (endpoint.requiresDocsAuth && result.status === 401) {
      setIsSending(false);
      onSessionExpired();
      return;
    }
    setTryResults((prev) => ({
      ...prev,
      [endpoint.id]: result,
    }));
    setIsSending(false);
  };

  const snippet = (codeLang === 'curl' ? endpoint.curlTemplate : endpoint.jsTemplate).replaceAll(
    '{{ORIGIN}}',
    origin
  );
  const currentTryResult = tryResults[endpoint.id];

  return (
    <div className="space-y-6">
      {/* Top Documentation Header */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <h1 className="font-display text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              API documentation
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600">
              REST reference for LinkScope single-site scraping, progressive NDJSON batch extraction, Neon PostgreSQL history, and OpenAPI 3.1 schema access.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
                Public HTTP/HTTPS only · Private IPs blocked
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <Lock className="h-3 w-3 text-slate-400" aria-hidden="true" />
                Password-protected portal
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-700">OpenAPI 3.1.0</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopySpec}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              {copiedKey === 'openapi-json' ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Copy OpenAPI JSON</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadSpec}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download Spec</span>
            </button>
          </div>
        </div>
      </section>

      {/* 2-Column Docs Explorer */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* Left Endpoint Directory */}
        <aside
          aria-label="API endpoints"
          className="h-fit rounded-lg border border-slate-200 bg-white p-3"
        >
          {GROUPS.map((group, groupIndex) => (
            <div key={group} className={groupIndex > 0 ? 'mt-4 border-t border-slate-100 pt-3' : ''}>
              <h2 className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {group}
              </h2>
              <div className="space-y-0.5">
                {endpoints
                  .filter((ep) => ep.group === group)
                  .map((ep) => {
                    const active = ep.id === endpoint.id;
                    return (
                      <button
                        key={ep.id}
                        type="button"
                        onClick={() => handleSelectEndpoint(ep.id)}
                        className={`flex w-full items-center gap-2 rounded-md px-2 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                          active
                            ? 'bg-slate-100 text-slate-900'
                            : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                        }`}
                      >
                        <span
                          className={`w-12 shrink-0 font-mono text-[11px] font-semibold ${methodTextClass(
                            ep.method
                          )}`}
                        >
                          {ep.method}
                        </span>
                        <span className="min-w-0 truncate font-mono text-xs">{ep.path}</span>
                      </button>
                    );
                  })}
              </div>
            </div>
          ))}
        </aside>

        {/* Right Detail Panel */}
        <div className="min-w-0 space-y-6">
          {/* Endpoint Overview */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                <span className={`font-mono text-xs font-bold ${methodTextClass(endpoint.method)}`}>
                  {endpoint.method}
                </span>
                <code className="break-all font-mono text-sm font-semibold text-slate-900 sm:text-base">
                  {endpoint.path}
                </code>
              </div>
              <button
                type="button"
                onClick={() =>
                  markCopied(`path-${endpoint.id}`, `${origin}${endpoint.path}`, 'endpoint URL')
                }
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                {copiedKey === `path-${endpoint.id}` ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Copy URL</span>
              </button>
            </div>

            <h2 className="mt-4 font-display text-lg font-semibold text-slate-900">
              {endpoint.summary}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{endpoint.description}</p>
            <p className="mt-3 text-xs font-medium text-slate-500">{endpoint.meta}</p>

            {/* Parameters Table */}
            {endpoint.params.length > 0 && (
              <div className="mt-6">
                <h3 className="font-display text-sm font-semibold text-slate-900">Parameters</h3>
                <div className="mt-2 overflow-x-auto rounded-md border border-slate-200">
                  <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                        <th className="px-3 py-2 font-medium">Name</th>
                        <th className="px-3 py-2 font-medium">In</th>
                        <th className="px-3 py-2 font-medium">Type</th>
                        <th className="px-3 py-2 font-medium">Description</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {endpoint.params.map((param) => (
                        <tr key={`${param.location}-${param.name}`}>
                          <td className="px-3 py-2.5 align-top font-mono font-semibold text-slate-900 whitespace-nowrap">
                            {param.name}
                            {param.required && (
                              <span className="ml-1 font-sans text-[10px] font-medium text-rose-600">
                                req
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 align-top text-slate-500 whitespace-nowrap">
                            {param.location}
                          </td>
                          <td className="px-3 py-2.5 align-top font-mono text-slate-700 whitespace-nowrap">
                            {param.type}
                          </td>
                          <td className="px-3 py-2.5 align-top text-slate-600">
                            {param.description}
                            {param.defaultValue && (
                              <span className="ml-1 text-slate-400">
                                Default: <code className="font-mono">{param.defaultValue}</code>
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Response Headers & Status Codes */}
            <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Response headers
                </h3>
                <div className="mt-2 divide-y divide-slate-100 rounded-md border border-slate-200">
                  {endpoint.responseHeaders.map((header) => (
                    <div key={header.name} className="px-3 py-2.5 text-xs">
                      <code className="font-mono font-semibold text-slate-900">{header.name}</code>
                      <p className="mt-0.5 text-slate-600">{header.description}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">Status codes</h3>
                <div className="mt-2 divide-y divide-slate-100 rounded-md border border-slate-200">
                  {endpoint.statuses.map((st) => (
                    <div key={st.code} className="flex items-start gap-3 px-3 py-2.5 text-xs">
                      <span
                        className={`w-8 shrink-0 font-mono font-semibold tabular-nums ${statusTextClass(
                          st.code
                        )}`}
                      >
                        {st.code}
                      </span>
                      <span className="text-slate-600">{st.description}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Code Examples & Sample Response */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-4 border-b border-transparent">
                <button
                  type="button"
                  onClick={() => setCodeLang('curl')}
                  className={`border-b-2 pb-1 text-xs font-semibold transition-colors ${
                    codeLang === 'curl'
                      ? 'border-blue-700 text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  cURL
                </button>
                <button
                  type="button"
                  onClick={() => setCodeLang('js')}
                  className={`border-b-2 pb-1 text-xs font-semibold transition-colors ${
                    codeLang === 'js'
                      ? 'border-blue-700 text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  JavaScript fetch
                </button>
              </div>
              <button
                type="button"
                onClick={() => markCopied(`code-${endpoint.id}-${codeLang}`, snippet, 'example')}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                {copiedKey === `code-${endpoint.id}-${codeLang}` ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Copy</span>
              </button>
            </div>

            <pre className="mt-3 overflow-x-auto rounded-md bg-[#0f172a] p-4 font-mono text-xs leading-relaxed text-slate-100">
              <code>{snippet}</code>
            </pre>

            <h3 className="mt-5 font-display text-sm font-semibold text-slate-900">
              Sample response
            </h3>
            <pre className="mt-2 overflow-x-auto rounded-md bg-[#0f172a] p-4 font-mono text-xs leading-relaxed text-slate-100">
              <code>{endpoint.sampleResponse}</code>
            </pre>
          </section>

          {/* Interactive Try-It Panel (same-origin /api/* only) */}
          <section className="rounded-lg border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  Try this endpoint
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Sends a live same-origin request to{' '}
                  <code className="font-mono text-slate-700">
                    {endpoint.tryPath ?? endpoint.path}
                  </code>
                  .
                </p>
              </div>
              <button
                type="button"
                onClick={handleSendTryRequest}
                disabled={isSending}
                className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium text-white transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${
                  confirmClear
                    ? 'bg-rose-700 hover:bg-rose-800 focus-visible:ring-rose-600'
                    : 'bg-blue-700 hover:bg-blue-800 focus-visible:ring-blue-600'
                }`}
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {isSending
                    ? 'Sending…'
                    : confirmClear
                      ? 'Confirm Delete All'
                      : 'Send request'}
                </span>
              </button>
            </div>

            {endpoint.id === 'history-delete-one' && (
              <div className="mt-4">
                <label
                  htmlFor="docs-path-id"
                  className="block text-xs font-medium text-slate-700"
                >
                  Report UUID (<code className="font-mono">id</code>)
                </label>
                <input
                  id="docs-path-id"
                  type="text"
                  value={pathDrafts[endpoint.id] ?? ''}
                  onChange={(e) =>
                    setPathDrafts((prev) => ({ ...prev, [endpoint.id]: e.target.value }))
                  }
                  placeholder="xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx"
                  className="mt-1.5 w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
            )}

            {endpoint.method === 'POST' && (
              <div className="mt-4">
                <label
                  htmlFor="docs-request-body"
                  className="block text-xs font-medium text-slate-700"
                >
                  Request JSON body
                </label>
                <textarea
                  id="docs-request-body"
                  rows={8}
                  spellCheck={false}
                  value={bodyDrafts[endpoint.id] ?? ''}
                  onChange={(e) =>
                    setBodyDrafts((prev) => ({ ...prev, [endpoint.id]: e.target.value }))
                  }
                  className="mt-1.5 w-full rounded-md border border-slate-200 bg-[#0f172a] p-3 font-mono text-xs leading-relaxed text-slate-100 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
                {endpoint.id === 'scrape-batch' && (
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    The live tester uses <code className="font-mono">?stream=false</code> to render the complete JSON response below.
                  </p>
                )}
              </div>
            )}

            {endpoint.requiresConfirm && confirmClear && (
              <p className="mt-3 text-xs font-medium text-rose-700">
                Warning: clicking Confirm Delete All will permanently clear all saved reports in Neon PostgreSQL.
              </p>
            )}

            {currentTryResult && (
              <div className="mt-4 space-y-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      currentTryResult.status === 0
                        ? 'text-rose-700'
                        : statusTextClass(currentTryResult.status)
                    }`}
                  >
                    {currentTryResult.status === 0
                      ? currentTryResult.statusText
                      : `HTTP ${currentTryResult.status} ${currentTryResult.statusText}`}
                  </span>
                  <span className="text-slate-400">·</span>
                  <span className="font-mono text-slate-600 tabular-nums">
                    {currentTryResult.durationMs} ms
                  </span>
                  {currentTryResult.headers.map((h) => (
                    <span key={h.key} className="font-mono text-[11px] text-slate-500">
                      {h.key}: {h.value}
                    </span>
                  ))}
                </div>

                {currentTryResult.error ? (
                  <p className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    {currentTryResult.error}
                  </p>
                ) : (
                  <pre className="max-h-96 overflow-auto rounded-md bg-[#0f172a] p-4 font-mono text-xs leading-relaxed text-slate-100">
                    <code>{currentTryResult.body}</code>
                  </pre>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
