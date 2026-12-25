import { ScraperWorkspace } from '@/components/ScraperWorkspace';
import { SignOutButton } from '@/components/SignOutButton';
import { getBrowserMapsApiKey } from '@/lib/google-maps';

export const dynamic = 'force-dynamic';

export default function DashboardPage() {
  const mapsApiKey = getBrowserMapsApiKey();
  return (
    <>
      <SignOutButton />
      <ScraperWorkspace mapsApiKey={mapsApiKey} />
    </>
  );
}
