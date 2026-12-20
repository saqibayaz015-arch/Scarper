# Daily Google Sheets scraping

The GitHub Actions workflow reads website URLs from `Sheet1`, calls the deployed LinkScope API, and appends successful results to `Sheet2`. LinkScope must confirm Neon persistence with the `X-DB-Saved: 1` response header before a row is marked completed.

## Required GitHub secrets

Add these under repository Settings → Secrets and variables → Actions → New repository secret:

- `GOOGLE_SERVICE_ACCOUNT_JSON`: complete JSON key for a Google Cloud service account.
- `LINKSCOPE_API_URL`: `https://scarper-nine.vercel.app`

Optional repository variable:
- `GOOGLE_SHEET_ID`: defaults to the configured spreadsheet ID in the workflow.

Enable the Google Sheets API in the Google Cloud project. Share the spreadsheet with the service account's `client_email` as an Editor. Keep the JSON key private; never commit it or paste it into chat.

## Sheet layout

- Input tab: `Sheet1`; website URL column header: `Website`.
- Output tab: `Sheet2`; the workflow creates the output header row if missing.
- The workflow adds `Scrape Status`, `Processed At`, `Scrape Error`, `Scrape Attempts`, and `Report ID` to the input sheet when space is available.

## Run

Open Actions → Daily Sheet Scrape → Run workflow. First choose `dry_run=true` to verify access and pending URLs. Then run with `dry_run=false` and a small `max_urls` (for example 3). Check Sheet2, input status columns, LinkScope History, and Neon before relying on the daily schedule.

The schedule is 01:00 UTC (06:00 Pakistan time). GitHub scheduled workflows can start late. Repeated input URLs are deduplicated; failed rows can be retried up to the configured attempt limit.
