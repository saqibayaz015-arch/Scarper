import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type {
  EmailRecord,
  EmailSourceMethod,
  PhoneRecord,
  PhoneSourceMethod,
  ScrapeResult,
  SocialPlatform,
  SocialProfileRecord,
  SocialScrapeStatus,
  WebsiteLinkRecord,
} from '../types';
import { getDb } from './index';
import {
  scrapeContacts,
  scrapeLinks,
  scrapeReports,
  scrapeSocialProfiles,
} from './schema';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(id: string): boolean {
  return UUID_REGEX.test(id);
}

export async function saveScrapeReport(result: ScrapeResult, userId: string, workspaceId: string): Promise<boolean> {
  if (result.isSample || !isValidUuid(result.id) || !userId.trim() || !isValidUuid(workspaceId)) return false;
  const db = getDb();
  if (!db) return false;

  const contactRows = [
    ...result.emails.map((email) => ({
      kind: 'email',
      value: email.value,
      normalized: email.value,
      context: email.context,
      platform: email.platform ?? null,
      method: email.method,
      source_url: email.sourceUrl,
    })),
    ...result.phones.map((phone) => ({
      kind: 'phone',
      value: phone.raw,
      normalized: phone.normalized,
      context: phone.context,
      platform: phone.platform ?? null,
      method: phone.method,
      source_url: phone.sourceUrl,
    })),
  ];

  const socialRows = result.socials.map((s) => ({
    platform: s.platform,
    platform_label: s.platformLabel,
    url: s.url,
    handle: s.handle,
    source_url: s.sourceUrl,
    status: s.status,
    status_note: s.statusNote,
    display_name: s.displayName ?? null,
    bio: s.bio ?? null,
    emails: s.emails,
    phones: s.phones,
    external_links: s.externalLinks,
  }));

  const linkRows = result.links.map((l) => ({
    url: l.url,
    text: l.text,
    type: l.type,
    source_url: l.sourceUrl,
  }));

  // One data-modifying CTE statement keeps the parent and all child rows
  // atomic on Neon's HTTP driver. Child inserts only run when this statement
  // inserted the report, so retries with the same report UUID are idempotent.
  const inserted = await db.execute(sql`
    WITH inserted_report AS (
      INSERT INTO scrape_reports (
        id, user_id, workspace_id, target_url, domain, site_title, site_description,
        scraped_at, duration_ms, crawl_subpages, max_pages, scrape_socials,
        pages_crawled, total_emails, total_phones, total_socials, total_links,
        summary, pages, warnings
      ) VALUES (
        ${result.id}::uuid,
        ${userId},
        ${workspaceId}::uuid,
        ${result.targetUrl},
        ${result.domain},
        ${result.siteTitle},
        ${result.siteDescription},
        ${new Date(result.scrapedAt)},
        ${Math.max(0, Math.round(result.durationMs))},
        ${result.options.crawlSubpages},
        ${result.options.maxPages},
        ${result.options.scrapeSocials},
        ${result.summary.pagesCrawled},
        ${result.summary.totalEmails},
        ${result.summary.totalPhones},
        ${result.summary.socialProfiles},
        ${result.links.length},
        ${JSON.stringify(result.summary)}::jsonb,
        ${JSON.stringify(result.pages)}::jsonb,
        ${JSON.stringify(result.warnings)}::jsonb
      )
      ON CONFLICT (id) DO NOTHING
      RETURNING id
    ),
    inserted_contacts AS (
      INSERT INTO scrape_contacts (
        report_id, kind, value, normalized, context, platform, method, source_url
      )
      SELECT inserted_report.id, item.kind, item.value, item.normalized,
        item.context, item.platform, item.method, item.source_url
      FROM inserted_report
      CROSS JOIN jsonb_to_recordset(${JSON.stringify(contactRows)}::jsonb) AS item(
        kind text, value text, normalized text, context text, platform text,
        method text, source_url text
      )
      RETURNING id
    ),
    inserted_socials AS (
      INSERT INTO scrape_social_profiles (
        report_id, platform, platform_label, url, handle, source_url, status,
        status_note, display_name, bio, emails, phones, external_links
      )
      SELECT inserted_report.id, item.platform, item.platform_label, item.url,
        item.handle, item.source_url, item.status, item.status_note,
        item.display_name, item.bio, item.emails, item.phones, item.external_links
      FROM inserted_report
      CROSS JOIN jsonb_to_recordset(${JSON.stringify(socialRows)}::jsonb) AS item(
        platform text, platform_label text, url text, handle text, source_url text,
        status text, status_note text, display_name text, bio text, emails jsonb,
        phones jsonb, external_links jsonb
      )
      RETURNING id
    ),
    inserted_links AS (
      INSERT INTO scrape_links (report_id, url, text, type, source_url)
      SELECT inserted_report.id, item.url, item.text, item.type, item.source_url
      FROM inserted_report
      CROSS JOIN jsonb_to_recordset(${JSON.stringify(linkRows)}::jsonb) AS item(
        url text, text text, type text, source_url text
      )
      RETURNING id
    )
    SELECT id FROM inserted_report
  `);

  return inserted.rows.length > 0;
}

function hydrateReport(
  row: typeof scrapeReports.$inferSelect,
  contacts: Array<typeof scrapeContacts.$inferSelect>,
  socials: Array<typeof scrapeSocialProfiles.$inferSelect>,
  links: Array<typeof scrapeLinks.$inferSelect>
): ScrapeResult {
  const emails: EmailRecord[] = [];
  const phones: PhoneRecord[] = [];

  for (const c of contacts) {
    if (c.kind === 'email') {
      emails.push({
        value: c.value,
        sourceUrl: c.sourceUrl,
        method: c.method as EmailSourceMethod,
        context: c.context === 'social' ? 'social' : 'website',
        platform: (c.platform as SocialPlatform | null) ?? undefined,
      });
    } else if (c.kind === 'phone') {
      phones.push({
        raw: c.value,
        normalized: c.normalized,
        sourceUrl: c.sourceUrl,
        method: c.method as PhoneSourceMethod,
        context: c.context === 'social' ? 'social' : 'website',
        platform: (c.platform as SocialPlatform | null) ?? undefined,
      });
    }
  }

  const socialRecords: SocialProfileRecord[] = socials.map((s) => ({
    platform: s.platform as SocialPlatform,
    platformLabel: s.platformLabel,
    url: s.url,
    handle: s.handle,
    sourceUrl: s.sourceUrl,
    status: s.status as SocialScrapeStatus,
    statusNote: s.statusNote,
    displayName: s.displayName ?? undefined,
    bio: s.bio ?? undefined,
    emails: s.emails ?? [],
    phones: s.phones ?? [],
    externalLinks: s.externalLinks ?? [],
  }));

  const linkRecords: WebsiteLinkRecord[] = links.map((l) => ({
    url: l.url,
    text: l.text,
    type: l.type === 'external' ? 'external' : 'internal',
    sourceUrl: l.sourceUrl,
  }));

  return {
    id: row.id,
    targetUrl: row.targetUrl,
    domain: row.domain,
    siteTitle: row.siteTitle,
    siteDescription: row.siteDescription,
    scrapedAt: row.scrapedAt.toISOString(),
    durationMs: row.durationMs,
    options: {
      crawlSubpages: row.crawlSubpages,
      maxPages: row.maxPages,
      scrapeSocials: row.scrapeSocials,
    },
    pages: row.pages ?? [],
    emails,
    phones,
    links: linkRecords,
    socials: socialRecords,
    summary: row.summary,
    warnings: row.warnings ?? [],
  };
}

export async function listScrapeReports(userId: string, workspaceId: string, limit = 25): Promise<ScrapeResult[] | null> {
  if (!userId.trim() || !isValidUuid(workspaceId)) return null;
  const db = getDb();
  if (!db) return null;

  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const reports = await db
    .select()
    .from(scrapeReports)
    .where(or(
      eq(scrapeReports.workspaceId, workspaceId),
      and(isNull(scrapeReports.workspaceId), eq(scrapeReports.userId, userId))
    ))
    .orderBy(desc(scrapeReports.scrapedAt))
    .limit(safeLimit);

  if (reports.length === 0) return [];

  const ids = reports.map((r) => r.id);
  const [contacts, socials, links] = await Promise.all([
    db.select().from(scrapeContacts).where(inArray(scrapeContacts.reportId, ids)),
    db.select().from(scrapeSocialProfiles).where(inArray(scrapeSocialProfiles.reportId, ids)),
    db.select().from(scrapeLinks).where(inArray(scrapeLinks.reportId, ids)),
  ]);

  const contactsByReport = new Map<string, typeof contacts>();
  const socialsByReport = new Map<string, typeof socials>();
  const linksByReport = new Map<string, typeof links>();

  for (const c of contacts) {
    const arr = contactsByReport.get(c.reportId) ?? [];
    arr.push(c);
    contactsByReport.set(c.reportId, arr);
  }
  for (const s of socials) {
    const arr = socialsByReport.get(s.reportId) ?? [];
    arr.push(s);
    socialsByReport.set(s.reportId, arr);
  }
  for (const l of links) {
    const arr = linksByReport.get(l.reportId) ?? [];
    arr.push(l);
    linksByReport.set(l.reportId, arr);
  }

  return reports.map((row) =>
    hydrateReport(
      row,
      contactsByReport.get(row.id) ?? [],
      socialsByReport.get(row.id) ?? [],
      linksByReport.get(row.id) ?? []
    )
  );
}

export async function deleteScrapeReport(id: string, userId: string, workspaceId: string): Promise<boolean> {
  if (!isValidUuid(id) || !userId.trim() || !isValidUuid(workspaceId)) return false;
  const db = getDb();
  if (!db) return false;

  const deleted = await db
    .delete(scrapeReports)
    .where(and(
      eq(scrapeReports.id, id),
      or(
        eq(scrapeReports.workspaceId, workspaceId),
        and(isNull(scrapeReports.workspaceId), eq(scrapeReports.userId, userId))
      )
    ))
    .returning({ id: scrapeReports.id });

  return deleted.length > 0;
}

export async function clearAllScrapeReports(userId: string, workspaceId: string): Promise<boolean> {
  if (!userId.trim() || !isValidUuid(workspaceId)) return false;
  const db = getDb();
  if (!db) return false;

  await db.delete(scrapeReports).where(or(
    eq(scrapeReports.workspaceId, workspaceId),
    and(isNull(scrapeReports.workspaceId), eq(scrapeReports.userId, userId))
  ));
  return true;
}
