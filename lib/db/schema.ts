import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgSchema,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type { CrawledPageInfo, ScrapeResult } from '../types';

// Neon Auth owns identity records. Application workspace records reference this ID.
const neonAuth = pgSchema('neon_auth');
export const authUsers = neonAuth.table('user', {
  id: uuid('id').primaryKey(),
});

export const workspaces = pgTable(
  'workspaces',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    type: text('type').notNull().default('personal'),
    ownerUserId: uuid('owner_user_id').notNull().references(() => authUsers.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('workspaces_slug_uidx').on(table.slug),
    uniqueIndex('workspaces_personal_owner_uidx').on(table.ownerUserId).where(sql`${table.type} = 'personal'`),
    index('workspaces_owner_user_id_idx').on(table.ownerUserId),
  ]
);

export const workspaceMembers = pgTable(
  'workspace_members',
  {
    workspaceId: uuid('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => authUsers.id, { onDelete: 'cascade' }),
    role: text('role').notNull().default('member'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.userId] }),
    index('workspace_members_user_id_idx').on(table.userId),
  ]
);

export const rateLimitBuckets = pgTable(
  'rate_limit_buckets',
  {
    bucketKey: text('bucket_key').primaryKey(),
    windowStartedAt: timestamp('window_started_at', { withTimezone: true }).notNull(),
    requestCount: integer('request_count').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('rate_limit_buckets_updated_at_idx').on(table.updatedAt)]
);

export const scrapeReports = pgTable(
  'scrape_reports',
  {
    id: uuid('id').primaryKey(),
    // Null only for legacy rows created before account authentication was added.
    userId: text('user_id'),
    workspaceId: uuid('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    targetUrl: text('target_url').notNull(),
    domain: text('domain').notNull(),
    siteTitle: text('site_title').notNull(),
    siteDescription: text('site_description').notNull().default(''),
    scrapedAt: timestamp('scraped_at', { withTimezone: true }).notNull().defaultNow(),
    durationMs: integer('duration_ms').notNull().default(0),
    crawlSubpages: boolean('crawl_subpages').notNull().default(true),
    maxPages: integer('max_pages').notNull().default(4),
    scrapeSocials: boolean('scrape_socials').notNull().default(true),
    pagesCrawled: integer('pages_crawled').notNull().default(0),
    totalEmails: integer('total_emails').notNull().default(0),
    totalPhones: integer('total_phones').notNull().default(0),
    totalSocials: integer('total_socials').notNull().default(0),
    totalLinks: integer('total_links').notNull().default(0),
    summary: jsonb('summary').$type<ScrapeResult['summary']>().notNull(),
    pages: jsonb('pages').$type<CrawledPageInfo[]>().notNull(),
    warnings: jsonb('warnings').$type<string[]>().notNull(),
  },
  (table) => [
    index('scrape_reports_user_id_scraped_at_idx').on(table.userId, table.scrapedAt),
    index('scrape_reports_workspace_id_scraped_at_idx').on(table.workspaceId, table.scrapedAt),
    index('scrape_reports_domain_idx').on(table.domain),
    index('scrape_reports_scraped_at_idx').on(table.scrapedAt),
  ]
);

export const scrapeContacts = pgTable(
  'scrape_contacts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    reportId: uuid('report_id').notNull().references(() => scrapeReports.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    value: text('value').notNull(),
    normalized: text('normalized').notNull(),
    context: text('context').notNull(),
    platform: text('platform'),
    method: text('method').notNull(),
    sourceUrl: text('source_url').notNull(),
  },
  (table) => [
    index('scrape_contacts_report_id_idx').on(table.reportId),
    index('scrape_contacts_kind_idx').on(table.kind),
  ]
);

export const scrapeSocialProfiles = pgTable(
  'scrape_social_profiles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    reportId: uuid('report_id').notNull().references(() => scrapeReports.id, { onDelete: 'cascade' }),
    platform: text('platform').notNull(),
    platformLabel: text('platform_label').notNull(),
    url: text('url').notNull(),
    handle: text('handle').notNull(),
    sourceUrl: text('source_url').notNull(),
    status: text('status').notNull(),
    statusNote: text('status_note').notNull(),
    displayName: text('display_name'),
    bio: text('bio'),
    emails: jsonb('emails').$type<string[]>().notNull(),
    phones: jsonb('phones').$type<string[]>().notNull(),
    externalLinks: jsonb('external_links').$type<string[]>().notNull(),
  },
  (table) => [index('scrape_social_profiles_report_id_idx').on(table.reportId)]
);

export const scrapeLinks = pgTable(
  'scrape_links',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    reportId: uuid('report_id').notNull().references(() => scrapeReports.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    text: text('text').notNull(),
    type: text('type').notNull(),
    sourceUrl: text('source_url').notNull(),
  },
  (table) => [index('scrape_links_report_id_idx').on(table.reportId)]
);

export const monthlyUsage = pgTable(
  'monthly_usage',
  {
    userId: text('user_id').notNull(),
    periodStart: date('period_start', { mode: 'date' }).notNull(),
    unitsUsed: integer('units_used').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.periodStart] }),
    index('monthly_usage_period_start_idx').on(table.periodStart),
  ]
);
