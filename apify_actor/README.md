# Scarper Apify Actor

This directory contains the isolated Apify Actor project for Scarper.

## Phase 3.1 scope

- Establish a dedicated Actor project directory.
- Add Apify Actor metadata and an initial input schema.
- Add the Node.js runtime package and container build definition.
- Add a minimal SDK entry point to verify Actor initialization.

**Important:** This is setup only. It does not scrape websites or call the production FastAPI service. Runtime scraping integration, input validation, output mapping, and error handling are Phase 3.2 and later.

## Local validation

```bash
cd apify_actor
npm install
npm start
```

Run with Apify CLI from this directory after installing the Apify CLI and authenticating with your own Apify account. No Apify account token or production API secret is stored in this repository.

## Phase tracking

See [`../docs/PHASE_3_ROADMAP.md`](../docs/PHASE_3_ROADMAP.md).
