import { NextResponse } from 'next/server';
import { getSafeDbErrorInfo, isDatabaseConfigured } from '@/lib/db';
import { clearAllScrapeReports, listScrapeReports } from '@/lib/db/repository';

export const runtime = 'nodejs';

export async function GET() {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({
      configured: false,
      items: [],
    });
  }

  try {
    const items = await listScrapeReports(25);
    return NextResponse.json({
      configured: true,
      items: items ?? [],
    });
  } catch (err) {
    const info = getSafeDbErrorInfo(err);
    console.error('Failed to read scrape history from Neon:', info);
    return NextResponse.json(
      { error: 'Could not load saved history from the database.' },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  if (!isDatabaseConfigured()) {
    return NextResponse.json({ configured: false, cleared: false });
  }

  try {
    const cleared = await clearAllScrapeReports();
    return NextResponse.json({ configured: true, cleared });
  } catch (err) {
    console.error('Failed to clear scrape history in Neon:', getSafeDbErrorInfo(err));
    return NextResponse.json(
      { error: 'Could not clear database history.' },
      { status: 500 }
    );
  }
}
