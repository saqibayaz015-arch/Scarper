# Daily Google Sheets scraping

The GitHub Actions workflow reads website URLs from `Sheet1`, calls the deployed LinkScope API, and appends successful results to `Sheet2`. LinkScope must confirm Neon persistence with the `X-DB-Saved: 1` response header before a row is marked completed.

## Google Cloud authentication (keyless)

This workflow uses GitHub Actions OIDC with Google Workload Identity Federation. It does not use or store a service-account JSON private key.

Add this repository variable under Settings → Secrets and variables → Actions → Variables:

- `GCP_WORKLOAD_IDENTITY_PROVIDER`: the full provider resource name, in this format: `projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/linkscope-github/providers/github`. Use the numeric Google Cloud project number, not the project ID.

The workflow impersonates the service account:
`saqibazservice@project-fddf3034-cbb6-44d1-a14.iam.gserviceaccount.com`

The spreadsheet must be shared with that service account as an Editor.

## Optional GitHub configuration

The workflow defaults to `https://scarper-nine.vercel.app` for the LinkScope API and to the configured spreadsheet ID. You do not need to add an API URL secret.

Optional repository variables:
- `LINKSCOPE_API_URL`: override the deployed API URL.
- `GOOGLE_SHEET_ID`: override the spreadsheet ID.

## Sheet layout

- Input tab: `Sheet1`; website URL column header: `Website`.
- Output tab: `Sheet2`; the workflow creates the output header row if missing.
- The workflow adds `Scrape Status`, `Processed At`, `Scrape Error`, `Scrape Attempts`, and `Report ID` to the input sheet when space is available.

## Run and verify

Open Actions → Daily Sheet Scrape → Run workflow. First choose `dry_run=true` to verify Google access and pending URLs without writing. Then run with `dry_run=false` and a small `max_urls` (for example 3). Check Sheet2, input status columns, LinkScope History, and Neon before relying on the daily schedule.

The schedule is 01:00 UTC (06:00 Pakistan time). The normal daily batch is capped at 50 URLs to stay within the 60-minute job limit. GitHub scheduled workflows can start late. Repeated input URLs are deduplicated; failed rows can be retried up to the configured attempt limit.
