export const OPENAPI_SPEC = {
  openapi: '3.1.0',
  info: {
    title: 'LinkScope API',
    version: '2.0.0',
    description:
      'REST API for extracting email addresses, phone numbers (including WhatsApp), website links, and social media contact metadata from single or multiple public websites using a hybrid Fast HTTP + FastAPI/Playwright engine, backed by Neon PostgreSQL and Drizzle ORM.',
  },
  servers: [{ url: '/', description: 'Current host' }],
  tags: [
    { name: 'Scraping', description: 'Single and multi-website contact extraction' },
    { name: 'History', description: 'Saved scrape reports stored in Neon PostgreSQL' },
    { name: 'Health', description: 'Service, database, and Playwright worker readiness' },
    { name: 'Spec', description: 'OpenAPI specification' },
  ],
  paths: {
    '/api/scrape': {
      post: {
        tags: ['Scraping'],
        summary: 'Scrape a single website',
        description:
          'Crawls the target homepage and priority contact/about subpages, extracts emails, phone numbers, internal/external links, and social media profile contact details. Results are cached for 5 minutes and persisted to Neon PostgreSQL when DATABASE_URL is configured.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['url'],
                properties: {
                  url: { type: 'string', example: 'https://example.com' },
                  crawlSubpages: { type: 'boolean', default: true },
                  maxPages: { type: 'integer', minimum: 1, maximum: 8, default: 4 },
                  scrapeSocials: { type: 'boolean', default: true },
                  forceRefresh: { type: 'boolean', default: false },
                  renderMode: {
                    type: 'string',
                    enum: ['auto', 'fast', 'browser'],
                    default: 'auto',
                    description:
                      'auto runs Fast HTTP first and escalates JS-rendered or blocked sites to the FastAPI + Playwright service when FASTAPI_SCRAPER_URL is set.',
                  },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Scrape completed',
            headers: {
              'X-Cache': { schema: { type: 'string', enum: ['HIT', 'MISS'] } },
              'X-DB-Saved': { schema: { type: 'string', enum: ['0', '1'] } },
              'X-Engine': {
                schema: {
                  type: 'string',
                  enum: ['http-fast', 'fastapi-http', 'fastapi-playwright'],
                },
              },
            },
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/ScrapeResult' },
              },
            },
          },
          '400': { description: 'Invalid URL, missing body, or blocked private/local address' },
          '422': { description: 'Domain resolution, timeout, or remote fetch failure' },
          '429': { description: 'Rate limit exceeded (25 requests/min per IP)' },
        },
      },
    },
    '/api/scrape/batch': {
      post: {
        tags: ['Scraping'],
        summary: 'Scrape multiple websites (up to 10)',
        description:
          'Runs up to 10 unique websites with concurrency 4. Streams NDJSON events by default (`start`, `progress`, `item`, `done`), or returns one JSON object when `?stream=false`.',
        parameters: [
          {
            name: 'stream',
            in: 'query',
            required: false,
            schema: { type: 'string', enum: ['false'] },
            description: 'Pass stream=false to receive a single JSON payload instead of NDJSON.',
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['urls'],
                properties: {
                  urls: {
                    oneOf: [
                      { type: 'array', items: { type: 'string' }, maxItems: 10 },
                      { type: 'string' },
                    ],
                    example: ['https://example.com', 'https://iana.org'],
                  },
                  crawlSubpages: { type: 'boolean', default: true },
                  maxPages: { type: 'integer', minimum: 1, maximum: 8, default: 4 },
                  scrapeSocials: { type: 'boolean', default: true },
                  forceRefresh: { type: 'boolean', default: false },
                  renderMode: {
                    type: 'string',
                    enum: ['auto', 'fast', 'browser'],
                    default: 'auto',
                  },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'NDJSON stream or JSON batch summary',
            content: {
              'application/x-ndjson': {
                schema: { type: 'string' },
              },
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    total: { type: 'integer' },
                    succeeded: { type: 'integer' },
                    failed: { type: 'integer' },
                    totalDurationMs: { type: 'integer' },
                    items: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/BatchItemResult' },
                    },
                  },
                },
              },
            },
          },
          '400': { description: 'Invalid JSON or missing URLs' },
          '429': { description: 'Rate limit exceeded (10 requests/min per IP)' },
        },
      },
    },
    '/api/places/search': {
      post: {
        tags: ['Scraping'],
        summary: 'Search businesses by city via Google Maps Places API (New)',
        description:
          'Returns live, uncached business listings (name, address, phone, website, coordinates, rating) for selected categories in any city.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['city', 'categories'],
                properties: {
                  city: { type: 'string', minLength: 2, maxLength: 120 },
                  categories: {
                    type: 'array',
                    items: {
                      type: 'string',
                      enum: ['cafe', 'restaurant', 'lawyer', 'real_estate_agency', 'medical_clinic'],
                    },
                    minItems: 1,
                    maxItems: 5,
                  },
                  pageSize: { type: 'integer', minimum: 1, maximum: 20, default: 10 },
                  pageToken: { type: 'string' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Live business listings returned (Cache-Control: no-store)' },
          '400': { description: 'Invalid city, category, or pageToken' },
          '429': { description: 'Rate limit or Google Maps Platform quota exceeded' },
          '503': { description: 'Google Maps API key not configured' },
        },
      },
    },
    '/api/history': {
      get: {
        tags: ['History'],
        summary: 'List saved scrape reports',
        responses: {
          '200': {
            description: 'Recent saved reports (up to 25)',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    configured: { type: 'boolean' },
                    items: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/ScrapeResult' },
                    },
                  },
                },
              },
            },
          },
          '500': { description: 'Database read failed' },
        },
      },
      delete: {
        tags: ['History'],
        summary: 'Clear all saved scrape reports',
        responses: {
          '200': {
            description: 'History cleared',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    configured: { type: 'boolean' },
                    cleared: { type: 'boolean' },
                  },
                },
              },
            },
          },
          '500': { description: 'Database delete failed' },
        },
      },
    },
    '/api/history/{id}': {
      delete: {
        tags: ['History'],
        summary: 'Delete a saved report by UUID',
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
        responses: {
          '200': { description: 'Report deleted' },
          '400': { description: 'Invalid UUID format' },
          '404': { description: 'Report not found' },
          '500': { description: 'Database delete failed' },
        },
      },
    },
    '/api/health': {
      get: {
        tags: ['Health'],
        summary: 'Check API, database, and Playwright service status',
        responses: {
          '200': {
            description: 'Current readiness without exposing credentials or service URLs',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    status: { type: 'string', enum: ['ok'] },
                    database: { type: 'boolean' },
                    playwrightService: {
                      type: 'object',
                      properties: {
                        configured: { type: 'boolean' },
                        healthy: { type: 'boolean' },
                        browserReady: { type: 'boolean' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/api/openapi': {
      get: {
        tags: ['Spec'],
        summary: 'Retrieve OpenAPI 3.1 JSON specification (Bearer token required)',
        responses: {
          '200': { description: 'OpenAPI 3.1 JSON document' },
          '401': { description: 'Missing, expired, or invalid docs session token' },
        },
      },
    },
  },
  components: {
    schemas: {
      EmailRecord: {
        type: 'object',
        properties: {
          value: { type: 'string' },
          sourceUrl: { type: 'string' },
          method: { type: 'string', enum: ['mailto', 'json-ld', 'text', 'obfuscated', 'meta'] },
          context: { type: 'string', enum: ['website', 'social'] },
          platform: { type: 'string' },
        },
      },
      PhoneRecord: {
        type: 'object',
        properties: {
          raw: { type: 'string' },
          normalized: { type: 'string' },
          sourceUrl: { type: 'string' },
          method: { type: 'string', enum: ['tel', 'whatsapp', 'json-ld', 'text', 'meta'] },
          context: { type: 'string', enum: ['website', 'social'] },
          platform: { type: 'string' },
        },
      },
      SocialProfileRecord: {
        type: 'object',
        properties: {
          platform: { type: 'string' },
          platformLabel: { type: 'string' },
          url: { type: 'string' },
          handle: { type: 'string' },
          sourceUrl: { type: 'string' },
          status: { type: 'string', enum: ['extracted', 'restricted', 'error', 'skipped'] },
          statusNote: { type: 'string' },
          displayName: { type: 'string' },
          bio: { type: 'string' },
          emails: { type: 'array', items: { type: 'string' } },
          phones: { type: 'array', items: { type: 'string' } },
          externalLinks: { type: 'array', items: { type: 'string' } },
        },
      },
      WebsiteLinkRecord: {
        type: 'object',
        properties: {
          url: { type: 'string' },
          text: { type: 'string' },
          type: { type: 'string', enum: ['internal', 'external'] },
          sourceUrl: { type: 'string' },
        },
      },
      ScrapeResult: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid' },
          targetUrl: { type: 'string' },
          domain: { type: 'string' },
          siteTitle: { type: 'string' },
          siteDescription: { type: 'string' },
          scrapedAt: { type: 'string', format: 'date-time' },
          durationMs: { type: 'integer' },
          cached: { type: 'boolean' },
          engineUsed: {
            type: 'string',
            enum: ['http-fast', 'fastapi-http', 'fastapi-playwright'],
          },
          renderHint: {
            type: 'object',
            properties: {
              likelySpa: { type: 'boolean' },
              reasons: { type: 'array', items: { type: 'string' } },
            },
          },
          emails: { type: 'array', items: { $ref: '#/components/schemas/EmailRecord' } },
          phones: { type: 'array', items: { $ref: '#/components/schemas/PhoneRecord' } },
          socials: { type: 'array', items: { $ref: '#/components/schemas/SocialProfileRecord' } },
          links: { type: 'array', items: { $ref: '#/components/schemas/WebsiteLinkRecord' } },
          summary: {
            type: 'object',
            properties: {
              pagesCrawled: { type: 'integer' },
              totalEmails: { type: 'integer' },
              websiteEmails: { type: 'integer' },
              socialEmails: { type: 'integer' },
              totalPhones: { type: 'integer' },
              websitePhones: { type: 'integer' },
              socialPhones: { type: 'integer' },
              internalLinks: { type: 'integer' },
              externalLinks: { type: 'integer' },
              socialProfiles: { type: 'integer' },
              socialsExtracted: { type: 'integer' },
              socialsRestricted: { type: 'integer' },
            },
          },
          warnings: { type: 'array', items: { type: 'string' } },
        },
      },
      BatchItemResult: {
        type: 'object',
        properties: {
          index: { type: 'integer' },
          url: { type: 'string' },
          domain: { type: 'string' },
          status: { type: 'string', enum: ['done', 'error'] },
          cached: { type: 'boolean' },
          engineUsed: {
            type: 'string',
            enum: ['http-fast', 'fastapi-http', 'fastapi-playwright'],
          },
          durationMs: { type: 'integer' },
          result: { $ref: '#/components/schemas/ScrapeResult' },
          error: { type: 'string' },
        },
      },
    },
  },
} as const;
