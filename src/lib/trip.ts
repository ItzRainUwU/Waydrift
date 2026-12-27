import {z} from 'zod'
import type {DayPlan} from '@/types/waydrift'

// Prices in the planner are per traveler. Round down so the group stays within its cap.
export function splitBudget(total:string, people:number, currency:string) {
  if (!total) return ''
  const digits = new Intl.NumberFormat('en',{style:'currency',currency}).resolvedOptions().maximumFractionDigits ?? 2
  const unit=10**digits
  return String(Math.floor(Math.round(Number(total)*unit)/people)/unit)
}

const time=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const shared=z.object({
  v:z.literal(1), area:z.string().min(1).max(240), date:z.string().date(),
  mode:z.enum(['walking','cycling','driving']), currency:z.string().regex(/^[A-Z]{3}$/),
  people:z.number().int().min(1).max(99),
  stops:z.array(z.object({
    name:z.string().min(1).max(300),lat:z.number().min(-90).max(90),lng:z.number().min(-180).max(180),
    start:time,end:time,cost:z.number().finite().nonnegative(),travel:z.number().nonnegative().finite()
  })).min(1).max(20)
})
export type SharedDay=z.infer<typeof shared>
export function shareHash(plan:DayPlan){
  const snapshot=shared.parse({
    v:1,area:plan.area.name,date:plan.request.date,mode:plan.request.mode,
    people:plan.partySize??1,currency:plan.totals.currencyCode,
    stops:plan.stops.map((s,i)=>({
      name:s.name,start:s.arrivalLocal,end:s.departureLocal,cost:s.estimatedCost,
      lat:+s.lat.toFixed(5),lng:+s.lng.toFixed(5),travel:plan.legs[i]?.durationMinutes??0
    }))
  })
  const data=new TextEncoder().encode(JSON.stringify(snapshot))
  return '#trip='+btoa(String.fromCharCode(...data)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
}
export function readShare(hash:string):SharedDay|null {
  if(!hash.startsWith('#trip=') || hash.length>48000)return null
  try{
    const data=atob(hash.slice(6).replaceAll('-','+').replaceAll('_','/'))
    return shared.parse(JSON.parse(new TextDecoder().decode(Uint8Array.from(data,c=>c.charCodeAt(0)))))
  }catch{return null}
}
