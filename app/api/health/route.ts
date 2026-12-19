import { NextResponse } from 'next/server';
import { isDatabaseConfigured } from '@/lib/db';
import { checkFastApiHealth } from '@/lib/fastapi-client';

export const runtime = 'nodejs';

export async function GET() {
  const playwrightService = await checkFastApiHealth(2000);
  return NextResponse.json(
    {
      status: 'ok',
      database: isDatabaseConfigured(),
      playwrightService,
    },
    {
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
