import { Actor } from 'apify';

await Actor.init();

try {
    const input = await Actor.getInput();
    Actor.log.info('Scarper Apify Actor project initialized.', {
        inputProvided: input !== null && input !== undefined,
        integrationPhase: '3.1',
        status: 'scaffold-only',
    });
    Actor.log.info('Scraping integration is intentionally deferred to Phase 3.2.');
} finally {
    await Actor.exit();
}
