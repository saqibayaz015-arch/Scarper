#!/usr/bin/env node
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseServiceAccount, SheetsClient } from './google-sheets.mjs';
import { INPUT_STATUS_HEADERS, OUTPUT_HEADERS, STATUS, buildOutputRecord, cellText, colLetter, findHeader, normalizeUrlKey, quoteSheet, recordToRow, validateUrl } from './lib.mjs';
import { scrapeUrl } from './linkscope.mjs';

const intEnv = (env, key, fallback) => {
  const n = Number.parseInt(env[key] ?? '', 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

export function loadConfig(env = process.env) {
  const missing = ['GOOGLE_SHEET_ID', 'GOOGLE_SERVICE_ACCOUNT_JSON', 'LINKSCOPE_API_URL'].filter(k => !String(env[k] ?? '').trim());
  return {
    missing, dryRun: String(env.DRY_RUN ?? '').toLowerCase() === 'true',
    spreadsheetId: String(env.GOOGLE_SHEET_ID ?? '').trim(),
    serviceAccountJson: env.GOOGLE_SERVICE_ACCOUNT_JSON ?? '',
    apiUrl: String(env.LINKSCOPE_API_URL ?? '').trim(),
    inputSheet: env.INPUT_SHEET_NAME || 'Sheet1', outputSheet: env.OUTPUT_SHEET_NAME || 'Sheet2',
    urlHeader: env.INPUT_URL_HEADER || 'Website', maxUrls: Math.max(1, intEnv(env, 'MAX_URLS_PER_RUN', 100)),
    minIntervalMs: intEnv(env, 'MIN_INTERVAL_MS', 3000), maxAttempts: Math.max(1, intEnv(env, 'MAX_ATTEMPTS', 3)),
    scrape: { crawlSubpages: String(env.CRAWL_SUBPAGES ?? 'true').toLowerCase() !== 'false',
      maxPages: Math.max(1, Math.min(8, intEnv(env, 'MAX_PAGES', 4))),
      timeoutMs: intEnv(env, 'REQUEST_TIMEOUT_MS', 40000), retries: Math.max(1, intEnv(env, 'API_RETRIES', 3)),
      retryBaseDelayMs: intEnv(env, 'API_RETRY_BASE_DELAY_MS', 5000) },
  };
}

export async function preflight(cfg, fetchImpl = fetch) {
  const res = await fetchImpl(`${cfg.apiUrl.replace(/\/+$/, '')}/api/health`, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`LinkScope health check failed: HTTP ${res.status}`);
  const health = await res.json();
  if (health?.status !== 'ok' || health?.database !== true) throw new Error('LinkScope health check failed or Neon DATABASE_URL is not configured.');
  return health;
}

export async function runSync(cfg, { sheets, log = () => {}, scrape = (url) => scrapeUrl(cfg.apiUrl, url, cfg.scrape, { log }) }) {
  const input = quoteSheet(cfg.inputSheet), output = quoteSheet(cfg.outputSheet);
  const values = await sheets.getValues(`${input}!A:Z`);
  if (!values.length) throw new Error(`Input sheet "${cfg.inputSheet}" is empty.`);
  const headers = values[0].map(v => String(v ?? '').trim());
  let urlCol = findHeader(headers, cfg.urlHeader);
  if (urlCol < 0) urlCol = findHeader(headers, 'URL');
  if (urlCol < 0) throw new Error(`URL column "${cfg.urlHeader}" not found in ${cfg.inputSheet}.`);
  const nameCol = findHeader(headers, 'Name'), addressCol = findHeader(headers, 'Address'), mapsCol = findHeader(headers, 'Google Maps');
  const cols = {};
  let next = headers.length;
  const additions = [];
  for (const [key, name] of Object.entries(INPUT_STATUS_HEADERS)) {
    let index = findHeader(headers, name);
    if (index < 0) { index = next++; additions.push({ index, name }); }
    cols[key] = index;
  }
  if (next > 26) throw new Error('Sheet1 has no free columns for status fields.');
  if (additions.length && !cfg.dryRun) await sheets.batchUpdateValues(additions.map(x => ({ range:`${input}!${colLetter(x.index)}1`, values:[[x.name]] })));
  const outValues = await sheets.getValues(`${output}!A:Z`);
  let outHeaders = (outValues[0] ?? []).map(v => String(v ?? '').trim());
  if (!outHeaders.length) {
    outHeaders = [...OUTPUT_HEADERS];
    if (!cfg.dryRun) await sheets.updateValues(`${output}!A1`, [outHeaders]);
  } else {
    const missing = OUTPUT_HEADERS.filter(h => findHeader(outHeaders, h) < 0);
    if (outHeaders.length + missing.length > 26) throw new Error('Sheet2 has no free columns for required output headers.');
    if (missing.length && !cfg.dryRun) await sheets.batchUpdateValues(missing.map((h,i) => ({ range:`${output}!${colLetter(outHeaders.length+i)}1`, values:[[h]] })));
    outHeaders = [...outHeaders, ...missing];
  }
  const outUrl = findHeader(outHeaders, 'Website URL'), outStatus = findHeader(outHeaders, 'Scrape Status'), outReport = findHeader(outHeaders, 'Report ID');
  const done = new Map();
  for (const row of outValues.slice(1)) if (cellText(row, outStatus).toLowerCase().startsWith('success')) done.set(normalizeUrlKey(cellText(row, outUrl)), cellText(row, outReport));
  const seen = new Set(), queue = [], stats = { pending:0, attempted:0, succeeded:0, failed:0, skipped:0 };
  const updates = [];
  const set = (row, fields) => Object.entries(fields).map(([k,v]) => ({ range:`${input}!${colLetter(cols[k])}${row}`, values:[[v]] }));
  for (let i=1;i<values.length;i++) {
    const row=values[i] ?? [], raw=cellText(row,urlCol); if (!raw) continue;
    const rowNum=i+1, key=normalizeUrlKey(raw), status=cellText(row,cols.status).toLowerCase();
    if (status === 'completed' || status === 'skipped') continue;
    if (seen.has(key)) { stats.skipped++; updates.push(...set(rowNum,{status:STATUS.SKIPPED,error:'Duplicate URL in Sheet1',processedAt:new Date().toISOString()})); continue; }
    seen.add(key);
    const valid=validateUrl(raw);
    if (!valid.ok) { updates.push(...set(rowNum,{status:STATUS.FAILED,error:valid.error,processedAt:new Date().toISOString()})); stats.failed++; continue; }
    if (done.has(key)) { updates.push(...set(rowNum,{status:STATUS.COMPLETED,error:'',reportId:done.get(key),processedAt:new Date().toISOString()})); continue; }
    if (status === 'failed' && (Number.parseInt(cellText(row,cols.attempts),10)||0) >= cfg.maxAttempts) continue;
    queue.push({rowNum,url:valid.url,raw,name:cellText(row,nameCol),address:cellText(row,addressCol),maps:cellText(row,mapsCol),attempts:Number.parseInt(cellText(row,cols.attempts),10)||0});
  }
  stats.pending=queue.length;
  if (cfg.dryRun) { log(`DRY RUN: ${queue.length} URLs ready; no writes performed.`); return stats; }
  if (updates.length) await sheets.batchUpdateValues(updates);
  let last=0;
  for (const item of queue.slice(0,cfg.maxUrls)) {
    const delay=last+cfg.minIntervalMs-Date.now(); if (delay>0) await new Promise(r=>setTimeout(r,delay)); last=Date.now();
    stats.attempted++;
    await sheets.batchUpdateValues(set(item.rowNum,{status:STATUS.PROCESSING,processedAt:new Date().toISOString()}));
    let reportId='';
    try {
      const result=await scrape(item.url); reportId=result.id;
      const record=buildOutputRecord(result,{row:item.rowNum,url:item.raw,name:item.name,address:item.address,googleMaps:item.maps});
      await sheets.appendValues(`${output}!A1`,[recordToRow(record,outHeaders)]);
      await sheets.batchUpdateValues(set(item.rowNum,{status:STATUS.COMPLETED,processedAt:new Date().toISOString(),error:'',attempts:item.attempts+1,reportId}));
      stats.succeeded++;
    } catch(err) {
      stats.failed++;
      await sheets.batchUpdateValues(set(item.rowNum,{status:STATUS.FAILED,processedAt:new Date().toISOString(),error:String(err?.message ?? err).slice(0,500),attempts:item.attempts+1,...(reportId?{reportId}:{})})).catch(e=>log(`Could not update row ${item.rowNum}: ${e.message}`));
      log(`Row ${item.rowNum} failed: ${err.message}`);
    }
  }
  return stats;
}

async function main() {
  const cfg=loadConfig();
  if (cfg.missing.length) throw new Error(`Missing environment variables: ${cfg.missing.join(', ')}`);
  const sheets=new SheetsClient(cfg.spreadsheetId,parseServiceAccount(cfg.serviceAccountJson));
  await preflight(cfg);
  const stats=await runSync(cfg,{sheets,log:console.log});
  console.log('Sheet sync finished:',stats);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,`## Daily sheet scrape\n\n${JSON.stringify(stats,null,2)}\n`);
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  main().catch(err=>{console.error(`::error::${err.message}`);process.exitCode=1;});
}
