import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { computeRedriftProposal } from '@/lib/agent/redrift';
import { generateStructuredJson } from '@/lib/llm/router';
import type { DayPlan, RedriftRequestInput } from '@/types/waydrift';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RedriftSchema = z.object({
  plan: z.any(),
  stopOrder: z.array(z.string()).min(2).max(20).optional(),
  trigger: z.enum(['reorder', 'rain', 'late', 'budget', 'replace_stop', 'refresh_weather', 'custom']),
  instruction: z.string().trim().min(2).max(260).optional(),
  lockedStopIds: z.array(z.string()).optional(),
  completedStopIds: z.array(z.string()).optional(),
  delayMinutes: z.number().int().min(10).max(120).optional(),
  newBudget: z.number().min(0).optional(),
  targetStopId: z.string().optional(),
  replacementPlaceId: z.string().optional(),
});

interface LlmRedriftDecision {
  trigger?: 'rain' | 'late' | 'budget' | 'replace_stop' | 'refresh_weather';
  delayMinutes?: number;
  newBudget?: number;
  stopOrder?: number;
}

export async function POST(req: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
  }

  const parsed = RedriftSchema.safeParse(rawBody);
  if (!parsed.success || !parsed.data.plan?.stops) {
    return NextResponse.json(
      { error: 'Invalid Re-Drift request payload' },
      { status: 400 }
    );
  }

  const input = parsed.data as RedriftRequestInput;

  // When user sends a natural-language Re-Drift instruction, let the 3-key Gemini router classify it first
  if (input.trigger === 'custom' && input.instruction) {
    const plan = input.plan as DayPlan;
    const stopList = plan.stops
      .map((s) => `${s.order}. ${s.name} (${s.indoorOutdoor}, ${s.locked ? 'locked' : 'unlocked'})`)
      .join('; ');
    const llm = await generateStructuredJson<LlmRedriftDecision>(
      `You map a traveler's live mid-trip change request into one Re-Drift tool action.
Return strictly JSON:
{
  "trigger": "rain" | "late" | "budget" | "replace_stop" | "refresh_weather",
  "delayMinutes": number (10-120, only if trigger="late"),
  "newBudget": number (>=0, only if trigger="budget"),
  "stopOrder": number (1-indexed stop to swap, only if trigger="replace_stop")
}`,
      `Current stops: ${stopList}. Current spend: ${plan.totals.estimatedSpend} ${plan.area.currencyCode}. Request: "${input.instruction}"`,
      { tier: 'fast', timeoutMs: 4500, maxAttempts: 2 }
    );

    if (llm.data?.trigger) {
      input.trigger = llm.data.trigger;
      if (llm.data.trigger === 'late' && typeof llm.data.delayMinutes === 'number') {
        input.delayMinutes = Math.max(10, Math.min(120, Math.round(llm.data.delayMinutes)));
      }
      if (llm.data.trigger === 'budget' && typeof llm.data.newBudget === 'number') {
        input.newBudget = Math.max(0, llm.data.newBudget);
      }
      if (llm.data.trigger === 'replace_stop' && typeof llm.data.stopOrder === 'number') {
        const stop = plan.stops[llm.data.stopOrder - 1];
        if (stop) input.targetStopId = stop.id;
      }
    }
  }

  try {
    const proposal = await computeRedriftProposal(input);
    return NextResponse.json({ status: 'ok', proposal });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to compute Re-Drift revision' },
      { status: 500 }
    );
  }
}
