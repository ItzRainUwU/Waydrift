// Isolated integration tests. External HTTP responses are controlled here only.
import {shareHash,readShare,splitBudget} from '../src/lib/trip'
import {destinationLight} from '../src/lib/storage/planner'
import {nearbyArea} from '../src/lib/apis/geocode'
import {verifiedPhoto,fileName} from '../src/lib/apis/photos'
import {strict as assert} from 'node:assert'
import {runWaydriftAgent} from '../src/lib/agent/planner'
import {computeRedriftProposal} from '../src/lib/agent/redrift'
import {buildPlanIcs} from '../src/lib/geo/externalLinks'
import {fetchHourlyWeather} from '../src/lib/apis/weather'
import {parseUserIntent} from '../src/lib/agent/intentParser'
import type {PlanStreamEvent} from '../src/types/waydrift'

const date='2027-01-01'
const categories=[{amenity:'cafe'},{shop:'books'},{tourism:'museum'},{leisure:'park'},{tourism:'viewpoint'},{shop:'second_hand'}]
const original=globalThis.fetch
let offline=false
async function test(){
 globalThis.fetch=async (input)=>{
   const url=new URL(String(input))
   const respond=(data:unknown)=>Response.json(data)
   if(url.pathname==='/reverse'){
     assert.equal(url.searchParams.get('lat'),'14.55')
     assert.equal(url.searchParams.get('lon'),'121.02')
     return respond({address:{city:'Makati',country:'Philippines',country_code:'ph'}})
   }
   if(url.hostname.startsWith('photon.'))return respond({features:[{properties:{name:'Makati',countrycode:'PH',country:'Philippines'},geometry:{coordinates:[121.02,14.55]}}]})
   if(url.hostname.startsWith('overpass'))return respond({elements:Array.from({length:24},(_,i)=>({type:'node',id:100+i,lat:14.55+.0006*i,lon:121.02+.0004*i,tags:{...categories[i%6],name:'Test venue '+i,opening_hours:'24/7'}}))})
   if(url.hostname.includes('open-meteo')){
     if(offline)throw new Error('offline')
     return respond({timezone:'Asia/Manila',utc_offset_seconds:28800,daily:{time:[date],sunset:[date+'T17:30'],sunrise:[date+'T06:15']},hourly:{
       time:Array.from({length:24},(_,i)=>date+'T'+String(i).padStart(2,'0')+':00'),temperature_2m:Array(24).fill(28),precipitation_probability:Array(24).fill(12),weather_code:Array(24).fill(2)
     }})
   }
   if(url.hostname.includes('routing.openstreetmap')){
     if(offline)throw new Error('offline')
     const coords=url.pathname.split('/').pop()!.split(';').map(c=>c.split(',').map(Number))
     const matrix=coords.map((_,i)=>coords.map((_,j)=>Math.abs(i-j)*450))
     return respond({code:'Ok',distances:matrix,durations:matrix,routes:[{geometry:{type:'LineString',coordinates:coords},distance:440,duration:360}]})
   }
   throw new Error('Unexpected request '+url.hostname)
 }
 const nearby=await nearbyArea(14.55217,121.02234)
 assert.equal(nearby.currencyCode,'PHP')
 assert.equal(nearby.name,'Makati')
 assert.equal(splitBudget('100',3,'PHP'),'33.33')
 assert.equal(splitBudget('100',3,'JPY'),'33')
 assert.equal(splitBudget('',4,'USD'),'')
 const moment=new Date('2026-12-26T22:00:00Z')
 assert.equal(destinationLight(moment,'Asia/Manila'),'morning')
 assert.equal(destinationLight(moment,'America/New_York'),'evening')
 assert.equal(destinationLight(moment,'UTC'),'night')
 assert.equal(destinationLight(moment,'America/Los_Angeles'),'afternoon')
 const prompt='6 hours in Makati, ₱600, coffee + thrift + sunset'
 const parsed=await parseUserIntent({prompt})
 assert.equal(parsed.intent.areaQuery,'Makati')
 assert.equal(parsed.intent.budget,600)
 const events:PlanStreamEvent[]=[]
 const p=await runWaydriftAgent({prompt,date,startTime:'12:00',partySize:3,budget:1800},ev=>events.push(ev))
 assert.ok(p,JSON.stringify(events.at(-1)))
 assert.equal(events.at(-1)?.type,'plan')
 assert.equal(p.totals.budget,600)
 assert.equal(p.totals.totalDurationMinutes,360)
 assert.equal(p.stops.at(-1)?.departureLocal,'18:00')
 assert.ok(p.stops.length>=3)
 assert.equal(p.legs.length,p.stops.length-1)
 assert.equal(p.totals.unverifiedLegCount,0)
 assert.equal(p.weather.available,true)
 assert.equal(p.area.currencyCode,'PHP')
 assert.equal(p.request.date,date)
 assert.ok(p.backupPlaces.length)
 assert.ok(buildPlanIcs(p).includes('DTSTART;TZID=Asia/Manila:20270101T120000'))
 const first=p.stops[0]
 assert.ok(p.totals.estimatedSpend<=600)
 const withPin=await runWaydriftAgent({prompt,date,startTime:'12:00',budget:400,lockedStops:[{id:first.id,osmId:first.osmId}]})
 assert.ok(withPin)
 assert.ok(withPin.stops.some(stop=>stop.id===first.id && stop.locked))
 assert.ok(withPin.totals.estimatedSpend<=400)
 const page={title:first.name,coordinates:[{lat:first.lat,lon:first.lng}]}
 assert.ok(verifiedPhoto(first,page))
 assert.ok(!verifiedPhoto(first,{...page,title:first.name+' Annex'}))
 assert.ok(!verifiedPhoto(first,{...page,coordinates:[{lat:first.lat+1,lon:first.lng}]}))
 assert.equal(fileName('https://upload.wikimedia.org/wikipedia/commons/thumb/1/11/Example_photo.jpg/640px-Example_photo.jpg'),'Example photo.jpg')
 assert.equal(fileName('https://thumb.wikimedia.org/wikipedia/commons/thumb/1/11/Example_photo.jpg/640px-Example_photo.jpg'),'Example photo.jpg')
 assert.equal(fileName('https://example.org/Example.jpg'),'')
 const originalPlan=JSON.stringify(p)
 const stopOrder=p.stops.map(stop=>stop.id).reverse()
 await assert.rejects(computeRedriftProposal({plan:p,trigger:'reorder',stopOrder:[first.id,first.id]}))
 const manual=(await computeRedriftProposal({plan:p,trigger:'reorder',stopOrder})).candidatePlan
 assert.deepEqual(manual.stops.map(s=>s.id),stopOrder)
 assert.equal(manual.stops[0].arrivalLocal,first.arrivalLocal)
 assert.equal(manual.legs[0].fromStopId,stopOrder[0])
 assert.equal(manual.legs[0].toStopId,stopOrder[1])
 assert.notEqual(manual.exports.googleMapsFullRouteUrl,p.exports.googleMapsFullRouteUrl)
 assert.equal(manual.totals.estimatedSpend,p.totals.estimatedSpend)
 const snapshot=readShare(shareHash({...manual,area:{...p.area,name:'東京'}}))
 assert.equal(snapshot?.area,'東京')
 assert.equal(snapshot?.people,3)
 assert.equal(snapshot?.stops[0].name,manual.stops[0].name)
 assert.ok(!JSON.stringify(snapshot).includes(prompt))
 assert.equal(readShare('#trip=broken'),null)
 assert.equal(readShare('#trip=e30'),null)
 await assert.rejects(computeRedriftProposal({plan:p,trigger:'replace_stop',targetStopId:first.id,lockedStopIds:[first.id]}))
 const change=await computeRedriftProposal({plan:p,trigger:'replace_stop',targetStopId:first.id,replacementPlaceId:p.backupPlaces[0].id})
 assert.equal(change.candidatePlan.stops[0].id,p.backupPlaces[0].id)
 assert.equal(JSON.stringify(p),originalPlan)
 const late=await computeRedriftProposal({plan:p,trigger:'late',delayMinutes:20})
 assert.equal(late.candidatePlan.stops[0].arrivalLocal,'12:20')
 assert.equal(late.candidatePlan.stops.at(-1)?.departureLocal,'18:00')
 const outside=await fetchHourlyWeather(14,121,'2027-04-01')
 assert.equal(outside.weather.available,false)
 assert.equal(outside.weather.date,'2027-04-01')
 offline=true
 await assert.rejects(computeRedriftProposal({plan:p,trigger:'refresh_weather'}))
 const estimate=await runWaydriftAgent({prompt,date})
 assert.ok(estimate)
 assert.equal(estimate.weather.available,false)
 assert.equal(estimate.totals.unverifiedLegCount,estimate.legs.length)
 assert.ok(!buildPlanIcs(estimate).includes('TZID=UTC'))
 console.log('Passed planning, timing, weather, routing, locking, revisions and calendar checks')
}
test().finally(()=>{globalThis.fetch=original}).catch(e=>{console.error(e);process.exitCode=1})
