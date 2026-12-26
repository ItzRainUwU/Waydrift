import { runWaydriftAgent } from '../src/lib/agent/planner';
import { computeRedriftProposal } from '../src/lib/agent/redrift';
import type { PlanStreamEvent } from '../src/types/waydrift';

async function testCity(label: string, prompt: string) {
  console.log(`\n==============================`);
  console.log(`TESTING: ${label}`);
  console.log(`PROMPT : ${prompt}`);
  const events: PlanStreamEvent[] = [];
  const plan = await runWaydriftAgent({ prompt }, (ev) => {
    events.push(ev);
    if (ev.type === 'trace_step') {
      console.log(`  [${ev.step.status.toUpperCase()}] ${ev.step.tool}: ${ev.step.label} (${ev.step.durationMs ?? 0}ms)`);
    } else if (ev.type === 'clarify') {
      console.log(`  [CLARIFY] Found ${ev.candidates.length} candidates for "${ev.query}":`);
      ev.candidates.forEach((c) => console.log(`     - ${c.displayName} (${c.countryCode}, ${c.currencyCode})`));
    } else if (ev.type === 'error') {
      console.log(`  [ERROR] ${ev.code}: ${ev.message}`);
    }
  });

  if (!plan) return null;

  console.log(`  AREA   : ${plan.area.displayName} | TZ: ${plan.area.timezone} | Currency: ${plan.area.currencyCode} (${plan.area.currencySymbol})`);
  console.log(`  WEATHER: available=${plan.weather.available}, sunset=${plan.weather.sunsetLocal ?? 'n/a'}, alerts=${plan.weather.alerts.length}`);
  console.log(`  STOPS  :`);
  plan.stops.forEach((s, i) => {
    const leg = plan.legs[i];
    console.log(
      `     ${s.order}. ${s.name} [${s.category}/${s.indoorOutdoor}] ${s.arrivalLabel}-${s.departureLabel} | ${plan.area.currencySymbol}${s.estimatedCost} (${s.priceConfidence}) | ${s.openingHoursStatus}`
    );
    if (leg) {
      console.log(`        -> ${leg.durationMinutes} min ${leg.mode} (${leg.distanceMeters}m, verified=${leg.verified})`);
    }
  });
  console.log(
    `  TOTALS : ${plan.totals.totalTravelMinutes} min ${plan.request.mode}, ${(plan.totals.totalDistanceMeters / 1000).toFixed(2)} km, saved ${(plan.routeComparison.savedMeters / 1000).toFixed(2)} km, spend ${plan.area.currencySymbol}${plan.totals.estimatedSpend}`
  );
  console.log(`  GMAPS  : ${plan.exports.googleMapsFullRouteUrl}`);
  return plan;
}

async function main() {
  const makatiPlan = await testCity(
    'Philippines (Makati)',
    '6 hours in Makati, ₱600, coffee + thrift + sunset'
  );

  await testCity(
    'Japan (Shibuya, Tokyo)',
    '5 hours in Shibuya, Tokyo, ¥4000, coffee + bookshop + sunset viewpoint'
  );

  await testCity(
    'Portugal (Chiado, Lisbon)',
    '5 hours in Chiado, Lisbon, €35, pastries + museum + sunset'
  );

  await testCity('Ambiguity Check (Springfield)', '4 hours in Springfield, $40, coffee + park');

  if (makatiPlan) {
    console.log(`\n==============================`);
    console.log(`TESTING RE-DRIFT (RAIN) ON MAKATI PLAN`);
    const proposal = await computeRedriftProposal({
      plan: makatiPlan,
      trigger: 'rain',
    });
    console.log(`  ACTION : ${proposal.actionLabel}`);
    console.log(`  HEADER : ${proposal.headline}`);
    console.log(
      `  DELTAS : walk ${proposal.diff.travelMinutesDelta >= 0 ? '+' : ''}${proposal.diff.travelMinutesDelta} min | spend ${proposal.diff.spendDelta >= 0 ? '+' : ''}${proposal.diff.spendDelta} | replaced=${proposal.diff.replacedStops.length}`
    );
    proposal.diff.replacedStops.forEach((r) => {
      console.log(`     SWAPPED: ${r.oldStop.name} (${r.oldStop.indoorOutdoor}) -> ${r.newStop.name} (${r.newStop.indoorOutdoor})`);
    });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
