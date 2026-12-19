import { ScraperWorkspace } from '@/components/ScraperWorkspace';
import { getBrowserMapsApiKey } from '@/lib/google-maps';

export const dynamic = 'force-dynamic';

export default function HomePage() {
  const mapsApiKey = getBrowserMapsApiKey();
  return <ScraperWorkspace mapsApiKey={mapsApiKey} />;
}
