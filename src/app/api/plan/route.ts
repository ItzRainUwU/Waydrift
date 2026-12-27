import {generateStructuredJson} from '@/lib/llm/router'
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { runWaydriftAgent } from '@/lib/agent/planner';
import type { PlanRequestInput, PlanStreamEvent } from '@/types/waydrift';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PlanBodySchema = z.object({
  partySize: z.number().int().min(1).max(99).optional(),
  prompt: z.string().min(2).max(500),
  date: z.string().date().optional(),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  durationHours: z.number().min(2).max(12).optional(),
  budget: z.number().min(0).nullable().optional(),
  currencyCode: z.string().min(3).max(5).optional(),
  mode: z.enum(['walking', 'cycling', 'driving']).optional(),
  selectedArea: z.any().optional(),
  lockedStops: z.array(z.object({id:z.string(),osmId:z.string()})).max(6).optional(),
  interests:z.array(z.enum(['coffee','thrift','park','museum','food','bookshop','viewpoint'])).max(7).optional(),
});

export async function POST(req: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
  }

  const parsed = PlanBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const input = parsed.data as PlanRequestInput;
  const wantsJsonOnly =
    req.nextUrl.searchParams.get('stream') === 'false' ||
    req.headers.get('accept') === 'application/json';

  if (wantsJsonOnly) {
    const events: PlanStreamEvent[] = [];
    const plan = await runWaydriftAgent(input, (ev) => events.push(ev),generateStructuredJson);
    const clarify = events.find((e) => e.type === 'clarify');
    const errorEv = events.find((e) => e.type === 'error');
    if (clarify && clarify.type === 'clarify') {
      return NextResponse.json({ status: 'clarify', ...clarify }, { status: 200 });
    }
    if (errorEv && errorEv.type === 'error') {
      return NextResponse.json({ status: 'error', ...errorEv }, { status: 422 });
    }
    return NextResponse.json({ status: 'ok', plan }, { status: 200 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: PlanStreamEvent) => {
        try {
          controller.enqueue(
            encoder.encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
          );
        } catch {
          // Client aborted stream
        }
      };

      try {
        await runWaydriftAgent(input, send,generateStructuredJson);
      } catch (err) {
        send({
          type: 'error',
          code: 'INTERNAL_ERROR',
          message: err instanceof Error ? err.message : 'Unexpected planning error',
          suggestions: ['Try again in a few seconds'],
        });
      } finally {
        try {
          controller.close();
        } catch {
          // Stream already closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}
