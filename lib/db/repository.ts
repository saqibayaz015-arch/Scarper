import { and, desc, eq, inArray } from 'drizzle-orm';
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

export async function saveScrapeReport(result: ScrapeResult, userId: string): Promise<boolean> {
  if (result.isSample || !isValidUuid(result.id) || !userId.trim()) return false;
  const db = getDb();
  if (!db) return false;

  // Persist the parent and all child rows atomically. The report UUID is the
  // idempotency key: concurrent/retried writes that already exist do not add
  // duplicate contacts, social profiles, or links.
  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(scrapeReports)
      .values({
        id: result.id,
        userId,
        targetUrl: result.targetUrl,
        domain: result.domain,
        siteTitle: result.siteTitle,
        siteDescription: result.siteDescription,
        scrapedAt: new Date(result.scrapedAt),
        durationMs: Math.max(0, Math.round(result.durationMs)),
        crawlSubpages: result.options.crawlSubpages,
        maxPages: result.options.maxPages,
        scrapeSocials: result.options.scrapeSocials,
        pagesCrawled: result.summary.pagesCrawled,
        totalEmails: result.summary.totalEmails,
        totalPhones: result.summary.totalPhones,
        totalSocials: result.summary.socialProfiles,
        totalLinks: result.links.length,
        summary: result.summary,
        pages: result.pages,
        warnings: result.warnings,
      })
      .onConflictDoNothing({ target: scrapeReports.id })
      .returning({ id: scrapeReports.id });

    if (inserted.length === 0) return false;

    const contactRows = [
      ...result.emails.map((email) => ({
        reportId: result.id,
        kind: 'email',
        value: email.value,
        normalized: email.value,
        context: email.context,
        platform: email.platform ?? null,
        method: email.method,
        sourceUrl: email.sourceUrl,
      })),
      ...result.phones.map((phone) => ({
        reportId: result.id,
        kind: 'phone',
        value: phone.raw,
        normalized: phone.normalized,
        context: phone.context,
        platform: phone.platform ?? null,
        method: phone.method,
        sourceUrl: phone.sourceUrl,
      })),
    ];

    if (contactRows.length > 0) {
      await tx.insert(scrapeContacts).values(contactRows);
    }

    if (result.socials.length > 0) {
      await tx.insert(scrapeSocialProfiles).values(
        result.socials.map((s) => ({
          reportId: result.id,
          platform: s.platform,
          platformLabel: s.platformLabel,
          url: s.url,
          handle: s.handle,
          sourceUrl: s.sourceUrl,
          status: s.status,
          statusNote: s.statusNote,
          displayName: s.displayName ?? null,
          bio: s.bio ?? null,
          emails: s.emails,
          phones: s.phones,
          externalLinks: s.externalLinks,
        }))
      );
    }

    if (result.links.length > 0) {
      await tx.insert(scrapeLinks).values(
        result.links.map((l) => ({
          reportId: result.id,
          url: l.url,
          text: l.text,
          type: l.type,
          sourceUrl: l.sourceUrl,
        }))
      );
    }

    return true;
  });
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

export async function listScrapeReports(userId: string, limit = 25): Promise<ScrapeResult[] | null> {
  if (!userId.trim()) return null;
  const db = getDb();
  if (!db) return null;

  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const reports = await db
    .select()
    .from(scrapeReports)
    .where(eq(scrapeReports.userId, userId))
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

export async function deleteScrapeReport(id: string, userId: string): Promise<boolean> {
  if (!isValidUuid(id) || !userId.trim()) return false;
  const db = getDb();
  if (!db) return false;

  const deleted = await db
    .delete(scrapeReports)
    .where(and(eq(scrapeReports.id, id), eq(scrapeReports.userId, userId)))
    .returning({ id: scrapeReports.id });

  return deleted.length > 0;
}

export async function clearAllScrapeReports(userId: string): Promise<boolean> {
  if (!userId.trim()) return false;
  const db = getDb();
  if (!db) return false;

  await db.delete(scrapeReports).where(eq(scrapeReports.userId, userId));
  return true;
}
