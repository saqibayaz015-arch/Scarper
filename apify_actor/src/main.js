import { Actor } from 'apify';
import { scrapeWithFastApi } from './fastapi-client.js';

await Actor.init();

try {
    const input = await Actor.getInput();
    if (!input) throw new Error('Actor input is required. Provide a website URL.');

    Actor.log.info('Starting Scarper FastAPI request.');
    const result = await scrapeWithFastApi(input);

    // Persist the raw backend response for the next output/dataset-mapping phase.
    await Actor.setValue('SCRAPE_RESULT', result);
    Actor.log.info('Scarper FastAPI scrape completed.', {
        targetUrl: result.target_url,
        domain: result.domain,
        pagesCrawled: result.summary?.pages_crawled,
        emailsFound: result.summary?.total_emails,
        phonesFound: result.summary?.total_phones,
    });
} catch (error) {
    Actor.log.error('Scarper Actor run failed.', { message: error?.message || 'Unknown error' });
    throw error;
} finally {
    await Actor.exit();
}
