import type { Metadata } from 'next';
import { DocsPortal } from '@/components/DocsPortal';
import { getDocsAuthStatus } from '@/lib/docs-auth';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'API Documentation — LinkScope',
  description: 'Password-protected REST API documentation for LinkScope.',
  robots: {
    index: false,
    follow: false,
  },
};

export default function DocsPage() {
  const { configured } = getDocsAuthStatus();
  return <DocsPortal initialConfigured={configured} />;
}
