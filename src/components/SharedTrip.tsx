'use client'
import {useState} from 'react'
import {buildFullGoogleMapsRouteUrl,buildStopExternalLinks} from '@/lib/geo/externalLinks'
import {formatTime12h} from '@/lib/geo/routingMath'
import {shareHash,type SharedDay} from '@/lib/trip'
import type {DayPlan} from '@/types/waydrift'
import {dateLabel,Icon} from './Controls'

export function ShareLink({plan}:{plan:DayPlan}){
 const [link,setLink]=useState('')
 const [status,setStatus]=useState('')
 async function copy(){
   try{
     const url=new URL(location.href)
     url.search=''
     url.hash=shareHash(plan)
     setLink(url.href);setStatus('Select and copy the link below.')
     try{await navigator.clipboard.writeText(url.href);setStatus('Link copied.')}
     catch{setStatus('Select and copy the link below.')}
   }catch{setStatus('Could not create this link. Try copying the trip summary.')}
 }
 return <>
   <button className="main" onClick={copy}><Icon name="share"/>Copy itinerary link</button>
   <small>Anyone with this link can see the stops, times, group size and estimated costs. Later changes need a new link.</small>
   {status&&<div role="status">{status}</div>}
   {link&&<><input aria-label="Itinerary link" readOnly value={link} onFocus={e=>e.target.select()}/>
      {['localhost','127.0.0.1','[::1]'].includes(location.hostname)&&<small>This preview link only works on this device. Create the link on the deployed site to share it with others.</small>}</>}
 </>
}

export function SharedTrip({day,close}:{day:SharedDay|null,close:()=>void}){
 if(!day)return <main className="sharedDay"><h1>Incomplete trip link</h1><p>Ask the sender for the full link.</p><button className="main" onClick={close}>Explore Waydrift</button></main>
 const fmt=new Intl.NumberFormat('en',{style:'currency',currency:day.currency})
 const spend=day.stops.reduce((sum,s)=>sum+s.cost,0)
 return <main className="sharedDay">
   <p>Shared itinerary · {dateLabel(day.date)}, {day.date.slice(0,4)}</p>
   <h1>A day in {day.area}</h1>
   <p>Local times · {day.mode} · Est. {fmt.format(spend)} per person{day.people>1?' · '+fmt.format(spend*day.people)+' for '+day.people:''}</p>
   <ol>{day.stops.map((s,i)=><li key={i}>
    <time>{formatTime12h(s.start)} – {formatTime12h(s.end)}</time>
    <a href={buildStopExternalLinks(s.name,s.lat,s.lng,day.mode).googleMapsDirections} target="_blank" rel="noreferrer">{s.name} ↗</a>
    <small>{fmt.format(s.cost)}{i<day.stops.length-1?' · '+s.travel+' min to next stop':''}</small>
   </li>)}</ol>
   <a className="main" href={buildFullGoogleMapsRouteUrl(day.stops,day.mode)} target="_blank" rel="noreferrer">Open route in Google Maps ↗</a>
   <small>Read-only snapshot. Check opening hours and weather before leaving.</small>
   <button onClick={close}>Back to Waydrift</button>
 </main>
}
