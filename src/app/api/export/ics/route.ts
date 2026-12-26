import { NextRequest, NextResponse } from 'next/server';
import { buildPlanIcs } from '@/lib/geo/externalLinks';
import type { DayPlan } from '@/types/waydrift';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { plan?: DayPlan };
    if (!body?.plan?.stops?.length) {
      return NextResponse.json({ error: 'Valid plan required to export .ics' }, { status: 400 });
    }

    const ics = buildPlanIcs(body.plan);
    const slug = (body.plan.area?.name || 'waydrift')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    const filename = `waydrift-${slug}-${body.plan.request?.date || 'day'}.ics`;

    return new Response(ics, {
      status: 200,
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to build .ics' },
      { status: 500 }
    );
  }
}
