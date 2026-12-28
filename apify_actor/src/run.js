import { buildDatasetRecord } from './dataset.js';
import { scrapeWithFastApi, validateActorInput } from './fastapi-client.js';

/**
 * Actor lifecycle. Failures must end with Actor.fail(): Actor.exit() ends the
 * process with exit code 0, which would mark a failed run as SUCCEEDED.
 */
export async function runActor(actor, log, scrape = scrapeWithFastApi) {
    await actor.init();
    let successMessage;

    try {
        const input = await actor.getInput();
        if (!input) throw new Error('Actor input is required. Provide a website URL.');

        log.info('Starting Scarper FastAPI request.');
        const result = await scrape(input);

        // Keep the raw backend response, including for scrapes that are rejected below.
        if (result && typeof result === 'object') await actor.setValue('SCRAPE_RESULT', result);

        await actor.pushData(buildDatasetRecord(validateActorInput(input).url, result));
        log.info('Scarper FastAPI scrape completed.', {
            targetUrl: result.target_url,
            domain: result.domain,
            pagesCrawled: result.summary?.pages_crawled,
            emailsFound: result.summary?.total_emails,
            phonesFound: result.summary?.total_phones,
        });
        successMessage = `Scraped ${result.domain || 'website'}: ${result.summary?.pages_crawled ?? 0} page(s), `
            + `${result.summary?.total_emails ?? 0} email(s), ${result.summary?.total_phones ?? 0} phone(s).`;
    } catch (error) {
        const message = error?.message || 'Unknown error';
        log.error('Scarper Actor run failed.', { message });
        await actor.fail(message);
        return;
    }

    await actor.exit(successMessage);
}
