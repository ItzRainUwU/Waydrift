import {useEffect,useRef, type ReactNode} from 'react'
import type {DayPlan, AgentTraceStep} from '@/types/waydrift'
import {hhmmToMinutes,formatTime12h} from '@/lib/geo/routingMath'

const paths:Record<string,string>={
 grip:'M9 5h.1M15 5h.1M9 12h.1M15 12h.1M9 19h.1M15 19h.1',
 tune:'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z',
 locate:'M12 2v4m0 12v4M2 12h4m12 0h4M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
 up:'M6 15l6-6 6 6',
 down:'M6 9l6 6 6-6',plus:'M12 4v16M4 12h16',sound:'M3 10v4m4-8v12m5-15v18m5-15v12m4-9v6',bike:'M8 16a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Zm15 0a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM4.5 16 9 8h7L12 16H4.5M7 5h3M8 5l4 11M14 4h2l3.5 12',car:'M3 17V11l3-7h12l3 7v6H3ZM4 10h16M6 14h1m10 0h1M5 17v3m14-3v3',
 bookmark:'M6 3h12v18l-6-4-6 4Z',left:'M20 12H4m7-7-7 7 7 7',arrow:'M4 12h16m-7-7 7 7-7 7',x:'M6 6l12 12M18 6 6 18',map:'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16',list:'M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11',
 play:'M8 4v16l12-8Z',stop:'M6 6h12v12H6z',lock:'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3',share:'M12 15V3m-5 5 5-5 5 5M4 13v8h16v-8',check:'M4 12l5 5L20 6'
}
export function Icon({name}:{name:string}){
 return paths[name]?<i aria-hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg></i>:<i aria-hidden className="mask" style={{maskImage:'url(/assets/icons/'+name+'.svg)'}}/>
}
export function Modal({title,children,close,busy=false}:{title:string,children:ReactNode,close:()=>void,busy?:boolean}){
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{
  const dialog=ref.current!
  dialog.showModal()
  return ()=>dialog.close()
 },[])
 return <dialog ref={ref} aria-labelledby="title" onCancel={e=>{e.preventDefault();if(!busy)close()}} onClick={e=>{if(e.target===ref.current&&!busy)close()}}>
   <div className="inside"><div className="spread"><h2 id="title">{title}</h2>{!busy&&<button id="close" aria-label="Close" onClick={close}><Icon name="x"/></button>}</div>
   <div id="detail">{children}</div></div>
 </dialog>
}
export function formatModelLabel(raw?:string){
 if(!raw||raw==='deterministic'||raw==='deterministic-fallback')return 'Live deterministic engine'
 if(/overpass/i.test(raw))return 'Overpass OSM'
 if(/open-meteo/i.test(raw))return 'Open-Meteo'
 if(/photon/i.test(raw))return 'Photon OSM'
 if(/nominatim/i.test(raw))return 'Nominatim OSM'
 if(/osrm/i.test(raw))return raw
 const cleaned=raw.replace(/^(?:gemini|groq|openrouter)#\d+:/i,'')
 return cleaned.replace(/-/g,' ').replace(/\b\w/g,c=>c.toUpperCase())
}
const msLabel=(ms?:number)=>ms===undefined?'':ms>=1000?(ms/1000).toFixed(1)+'s':Math.max(1,Math.round(ms))+'ms'
export function Trace({steps}:{steps:AgentTraceStep[]}){
 return <ol className="trace">{steps.map((s,i)=><li key={i} className={'traceItem trace-'+s.status}>
   <div className="traceTop"><b>{s.label}</b>{s.durationMs!==undefined&&<span className="traceMs">{msLabel(s.durationMs)}</span>}</div>
   <p>{s.detail}</p>
   <span className="tracePill">{formatModelLabel(s.source)}</span>
 </li>)}</ol>
}
export function Forecast({plan}:{plan:DayPlan}){
 const first=hhmmToMinutes(plan.stops[0].arrivalLocal),last=hhmmToMinutes(plan.stops.at(-1)!.departureLocal)
 const hours=plan.weather.hourly.filter(pt=>(pt.hour+1)*60>first&&pt.hour*60<last)
 return <div className="weather" aria-label="Hourly forecast">
  {!hours.length?<small>Weather unavailable for this date</small>:<>
  {hours.map(pt=><div key={pt.isoTime} className={pt.isRainRisk?'rain':''} title={pt.condition+' · '+pt.precipitationProbability+'% rain'}>
    <span>{pt.label}</span><Icon name={pt.icon}/><b>{pt.isRainRisk?pt.precipitationProbability+'% rain':pt.temperatureC+'°'}</b>
  </div>)}
  {plan.weather.sunsetLocal&&<div className="sunset"><span>Sunset</span><Icon name="sunset-golden"/><b>{formatTime12h(plan.weather.sunsetLocal)}</b></div>}
  </>}
 </div>
}
export const duration=(minutes:number)=>[minutes>=60?Math.floor(minutes/60)+'h':'',minutes%60?minutes%60+'m':''].filter(Boolean).join(' ')||'0m'
export const dateLabel=(date:string)=>new Date(date+'T12:00').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})
export function money(p:DayPlan,n:number){return p.totals.currencySymbol+n.toLocaleString('en-US',{maximumFractionDigits:2})}
export const distance=(m:number)=>m>=1000?(m/1000).toFixed(1)+' km':Math.round(m)+' m'
export const checked=(p:DayPlan)=>new Date(p.weatherCheckedAt).toLocaleString('en-US',{timeZone:p.area.timezone,month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
