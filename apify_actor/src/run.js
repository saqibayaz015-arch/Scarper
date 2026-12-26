import { scrapeWithFastApi } from './fastapi-client.js';

/**
 * Actor lifecycle. Failures must end with Actor.fail(): Actor.exit() ends the
 * process with exit code 0, which would mark a failed run as SUCCEEDED.
 */
export async function runActor(actor, scrape = scrapeWithFastApi) {
    await actor.init();

    try {
        const input = await actor.getInput();
        if (!input) throw new Error('Actor input is required. Provide a website URL.');

        actor.log.info('Starting Scarper FastAPI request.');
        const result = await scrape(input);

        // Persist the raw backend response for the next output/dataset-mapping phase.
        await actor.setValue('SCRAPE_RESULT', result);
        actor.log.info('Scarper FastAPI scrape completed.', {
            targetUrl: result.target_url,
            domain: result.domain,
            pagesCrawled: result.summary?.pages_crawled,
            emailsFound: result.summary?.total_emails,
            phonesFound: result.summary?.total_phones,
        });
    } catch (error) {
        const message = error?.message || 'Unknown error';
        actor.log.error('Scarper Actor run failed.', { message });
        await actor.fail(message);
        return;
    }

    await actor.exit();
}
