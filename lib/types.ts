export type SocialPlatform =
  | 'facebook'
  | 'instagram'
  | 'linkedin'
  | 'x'
  | 'youtube'
  | 'tiktok'
  | 'whatsapp'
  | 'telegram'
  | 'pinterest'
  | 'github'
  | 'discord'
  | 'snapchat'
  | 'threads';

export type EmailSourceMethod = 'mailto' | 'json-ld' | 'text' | 'obfuscated' | 'meta';
export type PhoneSourceMethod = 'tel' | 'whatsapp' | 'json-ld' | 'text' | 'meta';

export interface EmailRecord {
  value: string;
  sourceUrl: string;
  method: EmailSourceMethod;
  context: 'website' | 'social';
  platform?: SocialPlatform;
}

export interface PhoneRecord {
  raw: string;
  normalized: string;
  sourceUrl: string;
  method: PhoneSourceMethod;
  context: 'website' | 'social';
  platform?: SocialPlatform;
}

export interface WebsiteLinkRecord {
  url: string;
  text: string;
  type: 'internal' | 'external';
  sourceUrl: string;
}

export type SocialScrapeStatus = 'extracted' | 'restricted' | 'error' | 'skipped';

export interface SocialProfileRecord {
  platform: SocialPlatform;
  platformLabel: string;
  url: string;
  handle: string;
  sourceUrl: string;
  status: SocialScrapeStatus;
  statusNote: string;
  displayName?: string;
  bio?: string;
  emails: string[];
  phones: string[];
  externalLinks: string[];
}

export interface CrawledPageInfo {
  url: string;
  title: string;
  status: number;
  ok: boolean;
  error?: string;
  emailsFound: number;
  phonesFound: number;
  linksFound: number;
}

export type RenderMode = 'auto' | 'fast' | 'browser';
export type ScrapeEngineUsed = 'http-fast' | 'fastapi-http' | 'fastapi-playwright';

export interface ScrapeOptions {
  crawlSubpages: boolean;
  maxPages: number;
  scrapeSocials: boolean;
  forceRefresh?: boolean;
  renderMode?: RenderMode;
}

export interface ScrapeResult {
  id: string;
  targetUrl: string;
  domain: string;
  siteTitle: string;
  siteDescription: string;
  scrapedAt: string;
  durationMs: number;
  cached?: boolean;
  isSample?: boolean;
  engineUsed?: ScrapeEngineUsed;
  renderHint?: {
    likelySpa: boolean;
    reasons: string[];
  };
  options: ScrapeOptions;
  pages: CrawledPageInfo[];
  emails: EmailRecord[];
  phones: PhoneRecord[];
  links: WebsiteLinkRecord[];
  socials: SocialProfileRecord[];
  summary: {
    pagesCrawled: number;
    totalEmails: number;
    websiteEmails: number;
    socialEmails: number;
    totalPhones: number;
    websitePhones: number;
    socialPhones: number;
    internalLinks: number;
    externalLinks: number;
    socialProfiles: number;
    socialsExtracted: number;
    socialsRestricted: number;
  };
  warnings: string[];
}

export type BatchItemStatus = 'queued' | 'scanning' | 'done' | 'error';

export interface BatchItemResult {
  index: number;
  url: string;
  domain: string;
  status: BatchItemStatus;
  cached?: boolean;
  engineUsed?: ScrapeEngineUsed;
  durationMs?: number;
  result?: ScrapeResult;
  error?: string;
}

export interface BatchSummary {
  total: number;
  completed: number;
  succeeded: number;
  failed: number;
  cachedCount: number;
  totalEmails: number;
  totalPhones: number;
  totalSocials: number;
  totalLinks: number;
  totalDurationMs: number;
}
