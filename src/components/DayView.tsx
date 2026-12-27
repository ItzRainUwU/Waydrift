'use client'
import {ShareLink} from './SharedTrip'
import {ReorderStops} from './ReorderStops'
import dynamic from 'next/dynamic'
import {Fragment,useState,useEffect,useRef} from 'react'
import type {useWaydrift,StopAlternativeOption} from '@/hooks/useWaydrift'
import {VenueImage,useVenuePhotos} from './VenueImage'
import {Spirit} from './Spirit'
import {Forecast,Icon,Modal,Trace,money,distance,checked,duration,dateLabel,formatModelLabel} from './Controls'
import {hhmmToMinutes} from '@/lib/geo/routingMath'
import {playSfx} from '@/lib/audio/sfx'

const RouteMap=dynamic(()=>import('./RouteMap'),{ssr:false})
type Agent=ReturnType<typeof useWaydrift>
type Sheet='order'|'stop'|'change'|'why'|'export'|'replace'|'weather'|null
const external={target:'_blank',rel:'noreferrer'}
const delta=(n:number)=>(n>0?'+':'')+n
export function DayView({wd,home,notify}:{wd:Agent,home:()=>void,notify:(text:string)=>void}){
 const p=wd.plan!
 const {totals:t,weather,request,stops,legs}=p
 const people=p.partySize??1
 const originalTimes=new Map(stops.map(s=>[s.id,s.arrivalLabel]))
 const sunsetStop=stops.find(s=>s.isSunsetGoal)??stops[stops.length-1]
 const photos=useVenuePhotos(stops)
 const [sheet,setSheet]=useState<Sheet>(null)
 const [selection,setSelection]=useState(0)
 const [hovered,setHovered]=useState<number|null>(null)
 const [mapping,setMapping]=useState(false)
 const [choices,setChoices]=useState<StopAlternativeOption[]|null>(null)
 const [showError,setShowError]=useState(false)
 const [flashMood,setFlashMood]=useState<'happy'|'rain'|null>(null)
 const flashTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
 const list=useRef<HTMLElement>(null)
 function pulseMood(m:'happy'|'rain'){
   clearTimeout(flashTimer.current);setFlashMood(m);flashTimer.current=setTimeout(()=>setFlashMood(null),2200)
 }
 useEffect(()=>()=>clearTimeout(flashTimer.current),[])
 const selected=Math.min(selection,stops.length-1)
 const stop=stops[selected],last=stops.at(-1)!
 useEffect(()=>{
   if(sheet!=='replace')return
   const controller=new AbortController()
   wd.fetchStopAlternatives(stop.id,false,controller.signal).then(
     options=>{if(!controller.signal.aborted)setChoices(options)},
     ()=>{if(!controller.signal.aborted)setChoices([])}
   )
   return ()=>controller.abort()
 },[sheet,stop.id,wd.fetchStopAlternatives])
 const proposal=wd.redriftProposal
 const lockedNames=stops.filter(s=>s.locked).map(s=>s.name)
 const saved=wd.savedPlans.find(e=>e.plan.id===p.id)
 const isSaved=saved&&JSON.stringify(saved.plan)===JSON.stringify(p)
 const price=(n:number)=>money(p,n)
 const weatherRisk=weather.hourly.find(pt=>pt.isRainRisk && (pt.hour+1)*60>hhmmToMinutes(stops[0].arrivalLocal)&&pt.hour*60<hhmmToMinutes(last.departureLocal))
 const mismatch=weather.sunsetLocal&&request.anchorSunset&&(sunsetStop.arrivalLocal>weather.sunsetLocal||sunsetStop.departureLocal<weather.sunsetLocal)
 useEffect(()=>{setShowError(Boolean(wd.errorState));if(wd.errorState)pulseMood('rain')},[wd.errorState])
 useEffect(()=>{setSelection(0);setHovered(null);setMapping(false);list.current?.scrollTo(0,0);window.scrollTo(0,0);playSfx('planReady')},[p.id])
 useEffect(()=>{
   wd.speakNote(p.spirit.headlineNote,p.spirit.mood)
 },[p.id,p.spirit.headlineNote,p.spirit.mood,wd.speakNote])
 function pick(i:number){setSelection(i);setSheet('stop')}
 function close(){setSheet(null);if(proposal)wd.rejectRedrift()}
 function revise(params:Parameters<Agent['requestRedrift']>[0]){
   wd.stopSpeaking();close();setShowError(false);wd.requestRedrift(params)
 }
 function save(){
   try{wd.saveCurrentPlan();notify('Plan saved on this device.')}catch{notify('Storage is full or unavailable. Export the calendar instead.')}
 }
 function locate(){
   close()
   const phone=matchMedia('(max-width:850px)').matches
   if(phone)setMapping(!mapping)
   const target=phone&&mapping?'.stop':'.geoPin'
   requestAnimationFrame(()=>{
     const el=document.querySelectorAll<HTMLElement>(target)[selected]
     el?.focus({preventScroll:true});el?.scrollIntoView({block:'nearest'})
   })
 }
 return <main id="trip" className={mapping?'mapping':''}>
  <article id="list" ref={list}>
   <div className="intro">
     <div className="spread">
       <button onClick={home}><Icon name="left"/>Edit request</button>
       <div className="inline">
         <button onClick={save} disabled={!!isSaved}><Icon name={isSaved?'check':'bookmark'}/>{isSaved?'Saved':saved?'Update save':'Save'}</button>
         <button onClick={()=>setSheet('export')} aria-label="Share and export route"><Icon name="share"/>Share</button>
       </div>
     </div>
     <div className="eyebrow">{dateLabel(request.date)} · {stops[0].arrivalLabel} – {last.departureLabel}</div>
     <h1>{p.title}</h1>
     <div id="stats">{duration(t.totalDurationMinutes)} · {t.totalTravelMinutes} min {request.mode} · Est. {price(t.estimatedSpend)}{t.budget!==null?' of '+price(t.budget):''}{p.routeComparison.savedMeters>=150?' · Saved '+distance(p.routeComparison.savedMeters):''}</div>
     {people>1&&<p className="groupSpend">Prices per person · Est. {price(t.estimatedSpend*people)} for {people} travelers</p>}
     {t.overBudget&&<p className="warning">Over budget by {price(t.estimatedSpend-t.budget!)}.</p>}
     {mismatch&&<p className="warning">Sunset at {weather.sunsetLocal} falls outside your visit to {sunsetStop.name}.</p>}
     {t.unverifiedLegCount>0&&<p className="warning">Dashed routes are estimates. Check directions before leaving.</p>}
     <div className="tripTools"><button className="weatherLink" onClick={()=>setSheet('weather')}>
      <Icon name={weatherRisk?'rain-alert':'cloud-partly'}/>
      {!weather.available?'Forecast unavailable':weatherRisk?weatherRisk.precipitationProbability+'% rain at '+weatherRisk.label:'Hourly forecast'}
      <Icon name="arrow"/>
     </button>
     {stops.length>1&&<button onClick={()=>setSheet('order')}><Icon name="list"/>Reorder</button>}
     </div>
    </div>
    <section id="message" key={p.id} className={'bubblePop'+(wd.isSpeaking?' talking':'')}>
     <button type="button" id="dock" className="dockBtn" title={wd.isSpeaking?'Skip message':'Replay companion chirp'} aria-label={wd.isSpeaking?'Skip message':'Replay companion chirp'} onClick={()=>{if(wd.isSpeaking)wd.stopSpeaking();else wd.speakNote(p.spirit.headlineNote,flashMood??wd.spiritMood)}}><Spirit mood={flashMood??wd.spiritMood} speaking={wd.isSpeaking}/></button>
     <div><span className="srOnly" role="status">{p.spirit.headlineNote}</span><p className="dialogue" aria-hidden><span className="noteSize">{p.spirit.headlineNote}</span><span>{wd.isSpeaking?wd.spokenText:p.spirit.headlineNote}{wd.isSpeaking&&<span className="typeCaret"/>}</span></p>
       <div className="inline"><button id="why" onClick={()=>setSheet('why')}>How I planned this</button>
       </div>
     </div>
    </section>
    <div id="stops" key={p.id+'-stops'}>
     {stops.map((s,i)=><Fragment key={s.id}>
       <button style={{animationDelay:Math.min(i,6)*58+'ms'}} className={'stop'+(selected===i?' sel':'')+(hovered===i?' mapHover':'')} onFocus={()=>setSelection(i)} onPointerEnter={()=>setHovered(i)} onPointerLeave={()=>setHovered(prev=>prev===i?null:prev)} onClick={()=>pick(i)}>
         <span className="num">{i+1}</span>
         <span><time>{s.arrivalLabel}</time><b>{s.name}{s.locked&&<Icon name="lock"/>}</b>
          <small>{s.indoorOutdoor==='mixed'?'Mixed':s.indoorOutdoor==='indoor'?'Indoors':'Outdoors'} · {s.priceConfidence==='free'?'Free':'Est. '+price(s.estimatedCost)}{s.openingHoursStatus==='closed'?' · May be closed':''}</small></span>
         <VenueImage venue={s} photo={photos[s.id]}/>
       </button>
       {legs[i]&&<a style={{animationDelay:Math.min(i,6)*58+29+'ms'}} className="walk" {...external} href={legs[i].googleMapsDirUrl} title={'Directions to '+legs[i].toName}>
         <Icon name={request.mode==='walking'?'walk':'route-optimize'}/>{!legs[i].verified?'Est. ':''}{legs[i].durationMinutes} min · {distance(legs[i].distanceMeters)} ↗
       </a>}
     </Fragment>)}
    </div>
    <div className="actions">
     <button className="main" id="change" onClick={()=>setSheet('change')}><Icon name="redrift"/>Re-drift</button>
     {wd.previousPlan&&<button className="undo" onClick={()=>{wd.stopSpeaking();wd.undoLastChange();pulseMood('happy');notify('Restored previous plan.')}}>Undo</button>}
     <button id="mapToggle" onClick={()=>{setMapping(true);requestAnimationFrame(()=>document.getElementById('back')?.focus())}}><Icon name="map"/>Map</button>
    </div>
  </article>
  <section id="map" aria-label="Route map">
    <RouteMap plan={p} selected={selected} hovered={hovered} onHover={setHovered} onPick={pick}/>
    <Forecast plan={p}/>
    <button className="mapCaption" onClick={()=>pick(selected)}><span className="num">{selected+1}</span><span className="mapStopName">{stop.name}</span></button>
    <button id="back" onClick={()=>{setMapping(false);requestAnimationFrame(()=>document.getElementById('mapToggle')?.focus())}}><Icon name="list"/>Itinerary</button>
  </section>
  {sheet==='order'&&<ReorderStops stops={stops} close={close} apply={stopOrder=>revise({trigger:'reorder',stopOrder})}/>}
  {sheet==='stop'&&<Modal title={stop.name} close={close}>
    <VenueImage venue={stop} photo={photos[stop.id]} detail/>
    <small>{stop.arrivalLabel} – {stop.departureLabel} · {stop.indoorOutdoor} · {stop.priceConfidence==='free'?'Free':'Est. '+price(stop.estimatedCost)}</small>
    <p>{stop.reason}</p>
    {stop.address&&<p>{stop.address}</p>}
    <small>{stop.openingHoursNote} {stop.openingHoursRaw}</small>
    {stop.weatherAtStop&&<small>{stop.weatherAtStop.condition} · {stop.weatherAtStop.temperatureC}°C · {stop.weatherAtStop.precipitationProbability}% rain</small>}
    <a className="main" {...external} href={stop.externalLinks.googleMapsDirections}>Get directions ↗</a>
    <div className="pair">
      <button onClick={()=>{const nextLocked=!stop.locked;wd.toggleLockStop(stop.id);pulseMood('happy');playSfx('lock');notify(nextLocked?`Protected ${stop.name} for Re-drift.`:`Unlocked ${stop.name}.`)}}><Icon name="lock"/>{stop.locked?'Unlock':'Keep stop'}</button>
      <button disabled={stop.locked} onClick={()=>{setChoices(null);setSheet('replace')}}>Replace</button>
    </div>
    <button onClick={locate}>{mapping?'Find in itinerary':'Locate on map'}</button>
  </Modal>}
  {sheet==='replace'&&<Modal title={'Replace '+stop.name} close={close}>
    {!choices?<p role="status">Finding alternatives…</p>:choices.length?choices.map(c=>
      <button key={c.place.id} className="choice" onClick={()=>revise({trigger:'replace_stop',targetStopId:stop.id,replacementPlaceId:c.place.id})}>
       <span><b>{c.place.name}</b><small>{distance(c.distanceMeters)} away · Est. {price(c.estimatedCost)} · {c.place.indoorOutdoor}</small></span><Icon name="arrow"/>
      </button>):<p>No alternatives available. Try a different stop or check your connection.</p>}
    <button onClick={()=>setSheet('stop')}>Back to stop</button>
  </Modal>}
  {sheet==='why'&&<Modal title="How I planned this" close={close}>
    <p>{p.area.displayName}</p>
    <div className="agentGrid">
      <div><small>Reasoning</small><b>{formatModelLabel(p.llmProviderUsed)}</b></div>
      <div><small>Live checks</small><b>{p.trace.length} tool steps</b></div>
      <div><small>Route optimization</small><b>{p.routeComparison.savedMeters>=100?'Saved '+distance(p.routeComparison.savedMeters):p.routeComparison.method}</b></div>
      <div><small>Forecast</small><b>{weather.available?(weather.sunsetLocal?'Sunset '+weather.sunsetLocal:'Open-Meteo live'):'Unavailable'}</b></div>
    </div>
    <small>{distance(t.totalDistanceMeters)} · {t.totalTravelMinutes} minutes {request.mode}. Costs are estimates based on venue type; confirm hours before leaving.</small>
    <Trace steps={p.trace}/>
    <a href={p.exports.openStreetMapUrl} {...external}>© OpenStreetMap contributors ↗</a>
  </Modal>}
  {sheet==='export'&&<Modal title="Take your plan with you" close={close}>
    <ShareLink plan={p}/>
    <a {...external} href={p.exports.googleMapsFullRouteUrl}>Open route in Google Maps ↗</a>
    <button onClick={async()=>{
      const lines=[
        `${p.title} (${dateLabel(request.date)}, ${stops[0].arrivalLabel} – ${last.departureLabel})`,
        `${p.area.displayName} · ${duration(t.totalDurationMinutes)} · ${t.totalTravelMinutes} min ${request.mode} · Est. ${price(t.estimatedSpend)}${t.budget!==null?' of '+price(t.budget):''}`,
        '',
        ...(people>1?['Prices per person. Group estimate for '+people+': '+price(t.estimatedSpend*people),'']:[]),
        ...stops.flatMap((s,i)=>{
          const leg=legs[i]
          const row=`${s.order}. ${s.arrivalLabel}–${s.departureLabel} ${s.name} (${s.indoorOutdoor}, ${s.priceConfidence==='free'?'Free':'Est. '+price(s.estimatedCost)})`
          return leg?[row,`   ↳ ${leg.durationMinutes} min ${leg.mode} (${distance(leg.distanceMeters)})`]:[row]
        }),
        '',
        `Route: ${p.exports.googleMapsFullRouteUrl}`,
      ]
      try{
        await navigator.clipboard.writeText(lines.join('\n'))
        close();notify('Trip summary copied to clipboard.')
      }catch{
        close();notify('Could not access clipboard. Use Google Maps or .ics export.')
      }
    }}>Copy trip summary</button>
    <button onClick={async()=>{try{await wd.downloadIcs();close()}catch{close();notify('Could not export your calendar. Try again.')}}}>Download calendar (.ics)</button>
    <small>Times are local to {p.area.name}. {weather.available?p.area.timezone:'Check the destination time zone when importing.'}</small>
  </Modal>}
  {sheet==='weather'&&<Modal title="Hourly forecast" close={close}>
    <p>{dateLabel(request.date)} · {p.area.name}</p>
    {weather.available?<><small>Open-Meteo · Checked {checked(p)} · {weather.timezone}</small>
      <div>{weather.hourly.filter(h=>h.hour>=Number(stops[0].arrivalLocal.slice(0,2))&&h.hour<=Number(last.departureLocal.slice(0,2))).map(h=>
       <div className="hour" key={h.isoTime}><Icon name={h.icon}/><b>{h.label}</b><span>{h.temperatureC}°C</span><span>{h.precipitationProbability}% rain</span></div>)}</div>
      {weather.sunsetLocal&&<p>Sunset · {weather.sunsetLocal}</p>}</>:<p>Weather unavailable for this date.</p>}
    <button className="main" onClick={()=>revise({trigger:'refresh_weather'})}>Refresh & check route</button>
  </Modal>}
  {sheet==='change'&&<Modal title="Re-drift your day" close={close}>
    <p>Tell Waydrift what changed — or pick a quick adjustment below. Locked stops stay protected.</p>
    <form className="customRedrift" onSubmit={e=>{
      e.preventDefault()
      const text=String(new FormData(e.currentTarget).get('instruction')||'').trim()
      if(text.length>=2)revise({trigger:'custom',instruction:text})
    }}>
      <input name="instruction" aria-label="Tell Waydrift what changed" placeholder="e.g. Running 45 mins late, it started raining, under 500, swap stop 2…" minLength={2} maxLength={240} required/>
      <button className="main">Ask agent <Icon name="arrow"/></button>
    </form>
    <button className="choice" onClick={()=>revise({trigger:'refresh_weather'})}><Icon name="cloud-partly"/>Check the latest forecast</button>
    <button className="choice" onClick={()=>revise({trigger:'rain'})}><Icon name="rain-alert"/>Move an outdoor stop inside</button>
    <form className="adjust" onSubmit={e=>{e.preventDefault();revise({trigger:'late',delayMinutes:Number(new FormData(e.currentTarget).get('delay'))})}}>
      <label>Start later (minutes)<input type="number" name="delay" min={10} max={120} defaultValue={30} required/></label>
      <button>Shift start</button>
    </form>
    <form className="adjust" onSubmit={e=>{e.preventDefault();revise({trigger:'budget',newBudget:Number(new FormData(e.currentTarget).get('budget'))})}}>
      <label>New budget per person ({t.currencyCode})<input type="number" name="budget" min={0} step="0.01" defaultValue={Math.floor(t.estimatedSpend*.8)} required/></label>
      <button>Trim cost</button>
    </form>
  </Modal>}
  {wd.isRedrifting&&<Modal title="Checking your route" close={close} busy><div className="progress"/><p role="status">Your current plan stays in place.</p></Modal>}
  {proposal&&<Modal title={proposal.actionLabel} close={close}>
    {(proposal.trigger==='rain'||proposal.trigger==='refresh_weather')&&<div className="forecastShiftBanner"><Icon name={proposal.trigger==='rain'?'rain-alert':'cloud-partly'}/><span>{proposal.headline}</span></div>}
    <p>{proposal.reason}</p>
    {lockedNames.length>0&&<small className="protectedNote">Protected stops kept: {lockedNames.join(', ')}</small>}
    {proposal.diff.replacedStops.map(r=><div className="swapCard" key={r.oldStop.id}><del>{r.oldStop.name}</del><strong>{r.newStop.name}</strong></div>)}
    <div className="compare">
      {proposal.candidatePlan.stops.map((s,i)=><div key={s.id}><span>{s.order}. {s.name}{s.locked?' · Locked':''}</span><span>{originalTimes.has(s.id)&&originalTimes.get(s.id)!==s.arrivalLabel&&<del>{originalTimes.get(s.id)}</del>}{s.arrivalLabel}</span></div>)}
    </div>
    <p>Finish at {proposal.candidatePlan.stops.at(-1)!.departureLabel} · {proposal.candidatePlan.totals.totalTravelMinutes} min {request.mode} ({delta(proposal.diff.travelMinutesDelta)} min)</p>
    <p>Est. {price(t.estimatedSpend)} → {price(proposal.candidatePlan.totals.estimatedSpend)}{proposal.candidatePlan.totals.budget!==null?' of '+price(proposal.candidatePlan.totals.budget):''}</p>
    {people>1&&<small>Group estimate for {people} travelers · {price(proposal.candidatePlan.totals.estimatedSpend*people)}</small>}
    {proposal.diff.sunsetArrivalShiftMinutes!==null&&<small>Sunset stop arrival: {proposal.diff.sunsetArrivalShiftMinutes===0?'unchanged':`${delta(proposal.diff.sunsetArrivalShiftMinutes)} min`}</small>}
    {proposal.diff.constraintWarnings.map((warning,i)=><small key={i} className="warning">{warning}</small>)}
    <button className="main" onClick={()=>{setSelection(proposal.diff.replacedStops[0]?.stopIndex??0);wd.acceptRedrift();pulseMood('happy');playSfx('redrift');notify('Plan updated. Undo is available.')}}>Apply changes</button>
    <button onClick={close}>Keep current plan</button>
  </Modal>}
  {showError&&wd.errorState&&<Modal title="Your plan is unchanged" close={()=>setShowError(false)}>
    <p role="alert">{wd.errorState.message}</p>
    <button onClick={()=>setShowError(false)}>Back to plan</button>
  </Modal>}
 </main>
}
