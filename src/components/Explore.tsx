'use client'
import {useEffect,useMemo,useRef,useState} from 'react'
import dynamic from 'next/dynamic'
import type {useWaydrift} from '@/hooks/useWaydrift'
import type {AreaCandidate,RawPlace,StopCategory,TravelMode,WeatherSummary} from '@/types/waydrift'
import {fetchHourlyWeather} from '@/lib/apis/weather'
import {Budget} from './Budget'
import {splitBudget} from '@/lib/trip'
import {destinationLight,loadPlanner,rememberPlanner} from '@/lib/storage/planner'
import {nearbyArea,searchAreasWorldwide} from '@/lib/apis/geocode'
import {findRealPlaces} from '@/lib/apis/places'
import {getCategoryFallbackAsset} from '@/lib/geo/externalLinks'
import {formatTime12h} from '@/lib/geo/routingMath'
import {estimateStopCost,getCurrencyForCountry} from '@/lib/geo/currency'
import {Icon,Modal,dateLabel,distance} from './Controls'
import {ParkScene} from './ParkScene'
import {Spirit} from './Spirit'
const ExplorerMap=dynamic(()=>import('./ExplorerMap'),{ssr:false})
const start:AreaCandidate={id:'bengaluru',name:'Indiranagar',displayName:'Indiranagar, Bengaluru, India',countryCode:'IN',country:'India',city:'Bengaluru',region:'Karnataka',currencyCode:'INR',currencySymbol:'₹',lat:12.9784,lng:77.6408,source:'photon'}
const interests:[StopCategory,string][]=[['coffee','Coffee'],['museum','Art & culture'],['food','Local eats'],['park','Nature'],['bookshop','Books'],['viewpoint','Sunset'],['thrift','Markets']]
const ideas:[string,StopCategory[]][]=[['Slow Sunday',['coffee','bookshop','park']],['Golden hour',['museum','coffee','viewpoint']],['Local flavors',['food','thrift','coffee']],['Rainy day',['museum','bookshop','coffee']]]
type Panel='interests'|'personal'|'search'|'time'|'budget'|'list'|'weather'|'place'|null
const datestr=(dt:Date)=>new Date(dt.getTime()-dt.getTimezoneOffset()*60000).toISOString().slice(0,10)
import {VenueImage,useVenuePhotos} from './VenueImage'
import {playSfx} from '@/lib/audio/sfx'
export default function Explore({wd,ask,active,notify,how,tone,changeTone}:{how:()=>void,tone:string,changeTone:(tone:string)=>void,wd:ReturnType<typeof useWaydrift>,ask:()=>void,active:boolean,notify?:(text:string)=>void}){
 const [area,setArea]=useState(start)
 const [panel,setPanel]=useState<Panel>(null)
 const [vibes,setVibes]=useState<StopCategory[]>(['coffee','museum','viewpoint'])
 const [mood,setMood]=useState<'idle'|'thinking'|'happy'|'rain'|'sunset'>('idle')
 const [mode,setMode]=useState<TravelMode>('walking')
 const [day,setDay]=useState('')
 const [time,setTime]=useState('12:00')
 const [hours,setHours]=useState(6)
 const [people,setPeople]=useState(1)
 const [total,setTotal]=useState('1000')
 const budget=splitBudget(total,people,area.currencyCode)
 const [ready,setReady]=useState(false)
 const [light,setLight]=useState('evening')
 const lookupId=useRef(0)
 useEffect(()=>{
   const saved=loadPlanner()
   if(saved){
     setArea(saved.area);setTime(saved.time);setHours(saved.hours);setMode(saved.mode)
     setTotal(saved.total);setPeople(saved.people);setVibes(saved.vibes)
   }
   setReady(true)
   return ()=>{lookupId.current++;clearTimeout(animation.current)}
 },[])
 useEffect(()=>{
   if(ready)rememberPlanner({area,time,hours,mode,total,people,vibes})
 },[area,time,hours,mode,total,people,vibes,ready])
 const [weather,setWeather]=useState<WeatherSummary>()
 const [pool,setPool]=useState<RawPlace[]>([])
 const [busy,setBusy]=useState(true)
 const [retry,setRetry]=useState(0)
 const [pinned,setPinned]=useState<RawPlace[]>([])
 const [focus,setFocus]=useState<RawPlace>()
 const [hoveredPlace,setHoveredPlace]=useState<RawPlace>()
 const [filter,setFilter]=useState('')
 const [search,setSearch]=useState('')
 const [searching,setSearching]=useState(false)
 const [results,setResults]=useState<AreaCandidate[]>([])
 const [error,setError]=useState('')
 const [idea,setIdea]=useState(0)
 const scroll=useRef<HTMLDivElement>(null)
 const lastRainKey=useRef('')
 const animation=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
 useEffect(()=>{
    const refresh=()=>setLight(destinationLight(new Date(),weather?.available?weather.timezone:undefined))
    refresh()
    const timer=setInterval(refresh,60000)
    return ()=>clearInterval(timer)
 },[weather])
 function react(pose:typeof mood){
    clearTimeout(animation.current);setMood(pose);animation.current=setTimeout(()=>setMood('idle'),2400)
 }
 useEffect(()=>{
    if(!ready)return
    let stale=false
    setWeather(undefined)
    fetchHourlyWeather(area.lat,area.lng,day||undefined).then(r=>{if(!stale)setWeather(r.weather)})
    return ()=>{stale=true}
 },[area,day,retry,ready])
 useEffect(()=>{
    if(!ready)return
    let stale=false
    setBusy(true);setPool([]);setFocus(undefined)
    const params=new URLSearchParams({
      lat:String(area.lat),
      lng:String(area.lng),
      area:area.name,
      radius:'2200',
    })
    fetch('/api/places?'+params.toString())
      .then(async res=>{
        if(!res.ok)throw new Error('Server places HTTP '+res.status)
        const data=await res.json() as {places?:RawPlace[]}
        const serverPlaces=data.places||[]
        // If server IP was rate-limited by Overpass and only returned a sparse fallback, also fetch directly from user's browser
        if(serverPlaces.length<12){
          try{
            const direct=await findRealPlaces(area.lat,area.lng,area.name,[],2200)
            if(direct.places.length>serverPlaces.length)return direct.places
          }catch{}
        }
        if(!serverPlaces.length)throw new Error('Empty places')
        return serverPlaces
      })
      .catch(async()=>{
        const direct=await findRealPlaces(area.lat,area.lng,area.name,[],2200)
        return direct.places
      })
      .then(places=>{if(!stale)setPool(places)})
      .catch(()=>{})
      .finally(()=>{if(!stale)setBusy(false)})
    return ()=>{stale=true}
 },[area,retry,ready])
 const nearby=useMemo(()=>{
    const preferred=vibes.length?vibes:interests.map(([cat])=>cat)
    const groups=preferred.map(cat=>pool.filter(p=>p.category===cat))
    const ranked:RawPlace[]=[]
    for(let i=0;i<20;i++)for(const group of groups)if(group[i])ranked.push(group[i])
    return Array.from(new Set([...pinned,...ranked,...pool])).slice(0,18)
 },[pool,vibes,pinned])
 const pins=useMemo(()=>focus&&!nearby.includes(focus)?[...nearby,focus]:nearby,[nearby,focus])
 const chosen=focus||nearby[0]
 const photos=useVenuePhotos(pins,active)
 const hour=Number(time.split(':')[0])
 const starts=hour+Number(time.slice(-2))/60
 const forecast=weather?.hourly.filter(h=>h.hour+1>starts&&h.hour<starts+hours)
 const rain=forecast?.find(h=>h.isRainRisk)
 const sunset=weather?.sunsetLocal
 const currency=getCurrencyForCountry(area.countryCode)
 const estimate=(p:RawPlace)=>estimateStopCost(p.category,area.countryCode,currency,p.tags).amount
 const pinnedCost=pinned.reduce((a,b)=>a+estimate(b),0)
 const note=budget&&pinnedCost>Number(budget)?'Your must-visits exceed the budget. Unpin a stop or increase the limit.':pinned.length?'I’ll keep '+pinned[0].name+(pinned.length>1?' and '+(pinned.length-1)+' more':'')+' in your route.':rain?'There’s a '+rain.precipitationProbability+'% chance of rain at '+rain.label+'. I’ll look for indoor stops.':sunset&&vibes.includes('viewpoint')?'Sunset is at '+formatTime12h(sunset)+'. '+(starts+hours<Number(sunset.slice(0,2))+Number(sunset.slice(-2))/60?'Stay a little later to catch it.':'Let’s find a spot for golden hour.'):'Pick a few things you love. I’ll connect the stops in '+area.name+'.'
 const toggle=(cat:StopCategory)=>{
   setFocus(undefined)
   setVibes(prev=>prev.includes(cat)?prev.filter(v=>v!==cat):[...prev,cat])
   react(vibes.includes(cat)?'idle':cat==='viewpoint'?'sunset':'happy')
   playSfx('tap')
 }
 useEffect(()=>{
    if(!active||!rain)return
    const key=area.id+':'+(day||weather?.date||'')
    if(lastRainKey.current===key)return
    lastRainKey.current=key
    playSfx('rainShimmer')
 },[active,rain,area.id,day,weather?.date])
 useEffect(()=>{
    if(wd.errorState)react('rain')
 },[wd.errorState])
 const inspect=(place:RawPlace)=>{setFocus(place);setPanel('place');react('happy')}
 function pin(p:RawPlace){
   const removing=pinned.includes(p)
   setPinned(prev=>removing?prev.filter(q=>p!==q):[...prev,p])
   setPanel(null);react('happy')
   playSfx(removing?'unpin':'pin')
   notify?.(removing?`Removed ${p.name} from must-visits.`:`Pinned ${p.name} (${pinned.length+1}/4)`)
 }
 function choose(a:AreaCandidate){
    lookupId.current++;setSearching(false);setArea(a);setWeather(undefined);if(a.currencyCode!==area.currencyCode)setTotal('');setPinned([]);setDay('');setPanel(null);setResults([]);setSearch('');setError('');setFilter('');react('happy')
 }
 async function locate(){
    if(!navigator.geolocation){setError('Location is unavailable. Search by city instead.');return}
    const id=++lookupId.current
    setSearching(true);setError('');setResults([])
    try{
      const pos=await new Promise<GeolocationPosition>((resolve,reject)=>
        navigator.geolocation.getCurrentPosition(resolve,reject,{timeout:10000,maximumAge:300000}))
      if(id!==lookupId.current)return
      const nearby=await nearbyArea(pos.coords.latitude,pos.coords.longitude)
      if(id===lookupId.current)choose(nearby)
    }catch{
      if(id===lookupId.current)setError('Couldn’t find your area. Check location permissions or search by city.')
    }finally{if(id===lookupId.current)setSearching(false)}
 }
 async function lookup(q:string){
   if(q.trim().length<2)return
   const id=++lookupId.current
   setSearch(q);setError('');setSearching(true);setResults([])
   try{
     const options=await searchAreasWorldwide(q)
     if(id!==lookupId.current)return
     setResults(options)
     if(!options.length)setError('No matches. Add the city or country and try again.')
   }catch{if(id===lookupId.current)setError('Area lookup unavailable. Please try again.')}
   finally{if(id===lookupId.current)setSearching(false)}
 }
 function build(){
   wd.stopSpeaking()
   const labels=interests.filter(([key])=>vibes.includes(key)).map(([,name])=>name)
   wd.submitPlan({prompt:hours+' hours in '+area.displayName+', '+(labels.join(', ')||'local favorites')+', '+mode,
     partySize:people,selectedArea:area,date:day||undefined,startTime:time,durationHours:hours,mode,interests:vibes,
     currencyCode:area.currencyCode,budget:total===''?null:Number(total),lockedStops:pinned.map(({id,osmId})=>({id,osmId}))})
 }
 const close=()=>{lookupId.current++;setSearching(false);setPanel(null)}
 const activeMood=budget&&pinnedCost>Number(budget)?'rain':mood!=='idle'?mood:busy?'thinking':rain?'rain':vibes.includes('viewpoint')&&sunset?'sunset':'idle'
 const lastNote=useRef(note)
 useEffect(()=>{
   if(!active)return
   if(lastNote.current!==note){
     lastNote.current=note
     wd.speakNote(note,activeMood)
   }
 },[note,active,activeMood,wd.speakNote])
 const playing=wd.isSpeaking
 function speak(){if(playing)wd.stopSpeaking();else wd.speakNote(note,activeMood)}
 const visibleNote=playing?wd.spokenText:note
 const date=day||weather?.date
 const matches=pool.filter(p=>(p.name+' '+p.subcategory).toLowerCase().includes(filter.toLowerCase())).slice(0,70)
 return <main className="explorer" hidden={!active}>
  <section className="vista" data-light={light}>
   <ParkScene active={active&&!panel}/>
   <div className="locale">
     <button className="country" onClick={()=>setPanel('search')}><Icon name="pin-stop"/>{area.region||area.country} · Change area</button>
     <h1><button className={area.name.length>11?'longName':''} onClick={()=>setPanel('search')}><span>{area.name}</span><Icon name="down"/></button></h1>
     <button className="conditions" onClick={()=>setPanel('weather')}>
       {forecast?.length?<><Icon name={forecast[0].icon}/>{forecast[0].temperatureC}°C at {forecast[0].label} <span/> {rain?rain.precipitationProbability+'% rain':forecast[0].condition}</>:weather?'Check forecast':'Checking weather…'}
     </button>
   </div>
   <div className="host">
    <div key={wd.dialogueKey} className={'tip bubblePop'+(playing?' talking':'')}><span className="noteSize" aria-hidden>{note}</span><p aria-hidden>{visibleNote}{playing&&<span className="typeCaret" aria-hidden/>}</p>
    </div>
    <span role="status" className="srOnly">{note}</span>
    <button className="actor" data-reaction={mood}  aria-label={playing?'Skip message':'Replay companion chirp'} title={playing?'Skip message':'Replay companion chirp'} onClick={speak}>
     {active&&<Spirit mood={activeMood} speaking={wd.isSpeaking}/>}
     <span className="chirpIcon"><Icon name={playing?'stop':'sound'}/></span>
    </button>
   </div>
  </section>
  <div className="workbench">
    <section className="builder">
     <div className="spread"><h2>Shape your day</h2><button className="quiet" onClick={ask}><Icon name="agent-trace"/>Ask Waydrift</button></div>
     <div className="limits">
       <button onClick={()=>setPanel('time')}><Icon name="clock-window"/><span><small>{date?dateLabel(date):'Date & time'}</small><b>{formatTime12h(time)} · {hours} hours</b></span><Icon name="down"/></button>
       <button onClick={()=>setPanel('budget')}><Icon name="budget-wallet"/><span><small>{people>1?'Budget · '+people+' people':'Budget'}</small><b>{budget?area.currencySymbol+Number(budget).toLocaleString('en-US')+(people>1?' each':''):'Flexible'}</b></span><Icon name="down"/></button>
     </div>
     <div className="spread"><h3>What sounds good?</h3><button className="quiet" onClick={()=>{
       setVibes(ideas[idea][1]);setFocus(undefined);setIdea((idea+1)%ideas.length);react('happy');playSfx('surprise')
     }}><Icon name="redrift"/>Surprise me</button></div>
     <div className="interests">{interests.slice(0,6).map(([cat,label])=>
       <button key={cat} aria-pressed={vibes.includes(cat)} onClick={()=>toggle(cat)}>
        <img src={getCategoryFallbackAsset(cat)} alt=""/><span>{label}</span>
        {vibes.includes(cat)&&<b><Icon name="check"/></b>}
       </button>)}
     </div>
     <div className="spread extra">
      <button className="quiet" onClick={()=>setPanel('interests')}><Icon name={vibes.includes('thrift')?'check':'plus'}/>{vibes.includes('thrift')?'Markets · More interests':'More interests'}</button>
      {!!vibes.length&&<button className="quiet" onClick={()=>{setVibes([]);setFocus(undefined)}}>Clear picks</button>}
     </div>
     <div className="modes">{([['walking','Walk','walk'],['cycling','Bike','bike'],['driving','Drive','car']] as const).map(([value,label,icon])=>
       <button key={value} aria-pressed={mode===value} onClick={()=>{if(mode!==value){setMode(value);playSfx('tap')}}}><Icon name={icon}/>{label}</button>)}</div>
     {pinned.length>0&&<div className="kept"><small>Must-visit · Est. {area.currencySymbol}{pinnedCost}</small>{pinned.map(p=><button key={p.id} onClick={()=>pin(p)}>{p.name}<Icon name="x"/></button>)}</div>}
     {budget&&pinnedCost>Number(budget)&&<p className="warning">Your pinned stops alone exceed your budget.</p>}
     {wd.errorState&&<div role="alert" className="warning inline"><span>{wd.errorState.message}</span><button type="button" className="quiet" onClick={build}>Retry</button></div>}
     <div className="buildDock"><button className="main build" onClick={build} disabled={!ready||Boolean(budget&&pinnedCost>Number(budget))}>Plan my day <Icon name="arrow"/></button></div>
    </section>
    <section className="discover">
     <div className="spread"><h2>Explore nearby</h2><button className="quiet" onClick={()=>{setFilter('');setPanel('list')}}><Icon name="list"/>All places</button></div>
     <div className="atlas">
       {active&&<ExplorerMap area={area} places={pins} selected={chosen} hovered={hoveredPlace} onHover={setHoveredPlace} pinned={pinned} pick={inspect}/>}
       {busy?<span className="finding">Finding nearby places…</span>:!pool.length?<button className="finding" onClick={()=>setRetry(r=>r+1)}>Places unavailable · Retry</button>:
        <button className="finding" onClick={()=>{setFilter('');setPanel('list')}}><Icon name="pin-stop"/>{pool.length} places found</button>}
     </div>
     <div className="spread picks"><h3>{pinned.length?pinned.length+' pinned · Nearby picks':'Places to consider'}</h3>
       <div className="inline">{[-1,1].map(d=><button key={d} aria-label={d<0?'Previous places':'More places'} onClick={()=>scroll.current?.scrollBy({left:d*((scroll.current?.firstElementChild?.clientWidth||196)+16),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})}><Icon name={d<0?'left':'arrow'}/></button>)}</div>
     </div>
     <div className="reel" ref={scroll}>{nearby.map(p=>
       <article className={'venue'+(p===chosen?' highlight':'')+(hoveredPlace?.id===p.id?' mapHover':'')} key={p.id}>
        <button className="venueBody" onClick={()=>inspect(p)} onFocus={()=>setFocus(p)} onPointerEnter={()=>{setFocus(p);setHoveredPlace(p)}} onPointerLeave={()=>setHoveredPlace(prev=>prev?.id===p.id?undefined:prev)}>
          <VenueImage venue={p} photo={photos[p.id]}/><span><small>{p.subcategory} · {distance(p.distanceFromCenterMeters)}</small><b title={p.name}>{p.name}</b></span>
        </button>
        <button className="pin" aria-pressed={pinned.includes(p)} aria-label={(pinned.includes(p)?'Unpin ':'Pin ')+p.name} disabled={pinned.length>=4&&!pinned.includes(p)} onClick={()=>pin(p)}><Icon name={pinned.includes(p)?'check':'plus'}/></button>
       </article>)}
       {!nearby.length&&<div className="noResults">{busy?'Matching places to your interests…':'Try changing the area or refreshing nearby places.'}</div>}
     </div>
    </section>
  </div>
  <footer className="exploreFoot">
    <button className="quiet" onClick={how}>How Waydrift plans your day <Icon name="arrow"/></button>
    <button className="quiet" onClick={()=>setPanel('personal')}><Icon name="tune"/>Customize companion</button>
  </footer>
  {panel==='personal'&&<Modal title="Your companion" close={close}>
    <div className="tonePreview"><Spirit mood="happy" speaking={false}/></div>
    <div className="tones">{['apricot','rose','mint','lavender'].map(value=>
      <button key={value} aria-pressed={tone===value} onClick={()=>{if(tone!==value){changeTone(value);playSfx('tap')}}}><span data-swatch={value}/>{value}</button>)}</div>
    <small>Tap your companion to replay a note. The sound button in the header mutes all chirps and chimes.</small>
    <button className="main" onClick={close}>Done</button>
  </Modal>}
  {panel==='interests'&&<Modal title="More interests" close={close}>
    <button className="choice" aria-pressed={vibes.includes('thrift')} onClick={()=>toggle('thrift')}><Icon name="thrift"/>Markets &amp; vintage shops<Icon name={vibes.includes('thrift')?'check':'plus'}/></button>
    <small>Or replace your picks with a collection</small>
    {ideas.map(([title,cats])=><button className="choice" key={title} onClick={()=>{setVibes(cats);setFocus(undefined);react('happy');playSfx('surprise');close()}}>
     <span>{title}<small>{cats.map(c=>interests.find(([key])=>key===c)?.[1]).join(' · ')}</small></span><Icon name="arrow"/>
    </button>)}
    <button className="main" onClick={close}>Done</button>
  </Modal>}
  {panel==='search'&&<Modal close={close} title="Where to?">
    <form className="inline finder" onSubmit={e=>{e.preventDefault();lookup(search)}}>
      <input aria-label="City or neighborhood" value={search} onChange={e=>setSearch(e.target.value)} autoFocus placeholder="City or neighborhood" minLength={2} required/>
      <button className="main" disabled={searching}>Search</button>
    </form>
    <button className="choice" onClick={locate} disabled={searching}><Icon name="locate"/>Use my current location</button>
    <small>Uses approximate coordinates for a neighborhood lookup with OpenStreetMap. Waydrift remembers the selected area on this device.</small>
    {searching?<p role="status">Finding your area…</p>:error?<p role="alert">{error}</p>:results.length?results.map(a=><button key={a.id} className="choice" onClick={()=>choose(a)}>{a.displayName}<Icon name="arrow"/></button>):<>
     <small>Explore another area</small>
     {['Indiranagar, Bengaluru','Bandra, Mumbai','Hauz Khas, New Delhi','Shibuya, Tokyo','Chiado, Lisbon'].map(q=><button className="choice" key={q} onClick={()=>lookup(q)}>{q}<Icon name="arrow"/></button>)}</>}
  </Modal>}
  {panel==='time'&&<Modal title="Your time window" close={close}>
   <form className="settings" onSubmit={e=>{
     e.preventDefault();const f=new FormData(e.currentTarget)
     const newTime=String(f.get('time')),h=Number(f.get('hours'))
     if(Number(newTime.slice(0,2))+Number(newTime.slice(-2))/60+h>=24){
       const ctrl=e.currentTarget.querySelector('input[name=hours]') as HTMLInputElement
       ctrl.setCustomValidity('Finish before midnight.');ctrl.reportValidity();return
     }
     setTime(newTime);setHours(h);setDay(String(f.get('day')));close()
   }} onInput={e=>(e.currentTarget.querySelector('input[name=hours]') as HTMLInputElement).setCustomValidity('')}>
     <label>Local date<input type="date" name="day" defaultValue={date||datestr(new Date())} required/></label>
     <label>Start at<input type="time" name="time" defaultValue={time} required/></label>
     <label>Hours available<input type="number" min={2} max={12} step={0.5} defaultValue={hours} name="hours" required/></label>
     <button className="main">Apply</button>
   </form>
  </Modal>}
  {panel==='budget'&&<Budget close={close} people={people} total={total} currency={area.currencyCode}
    apply={(amount,count)=>{setPeople(count);setTotal(amount);close()}}/>}
  {panel==='list'&&<Modal title={'Places in '+area.name} close={close}>
    <input value={filter} placeholder="Search by name or category" aria-label="Filter nearby places" onChange={e=>setFilter(e.target.value)}/>
    <small>{matches.length} matches shown · OpenStreetMap</small>
    {matches.length?matches.map(p=><button className="choice" key={p.id} onClick={()=>inspect(p)}><span>{p.name}<small>{p.subcategory} · {distance(p.distanceFromCenterMeters)} from center</small></span><Icon name="arrow"/></button>):<div className="emptyState"><p>{filter?`No places match “${filter}”.`:'No mapped places loaded yet.'}</p>{filter?<button type="button" onClick={()=>setFilter('')}>Clear filter</button>:<button type="button" onClick={()=>{setRetry(r=>r+1);close()}}>Retry nearby search</button>}</div>}
  </Modal>}
  {panel==='place'&&chosen&&<Modal title={chosen.name} close={close}>
    <VenueImage venue={chosen} photo={photos[chosen.id]} detail/>
    <small>{chosen.subcategory} · {chosen.indoorOutdoor} · Est. {area.currencySymbol}{estimate(chosen)}</small>
    <p>{chosen.address||area.displayName}</p>
    <small>{chosen.openingHoursRaw||'Hours unconfirmed. Check with the venue.'}</small>
    <button className="main" disabled={pinned.length>=4&&!pinned.includes(chosen)} onClick={()=>pin(chosen)}>{pinned.includes(chosen)?'Unpin from my day':pinned.length>=4?'Four places already pinned':'Pin to my day'}</button>
    <a href={'https://www.google.com/maps/search/?api=1&query='+chosen.lat+','+chosen.lng} target="_blank" rel="noreferrer">View in Google Maps ↗</a>
    <button onClick={()=>setPanel('list')}>Browse more places</button>
  </Modal>}
  {panel==='weather'&&<Modal title="Weather for your day" close={close}>
    <p>{area.name} · {date&&dateLabel(date)}</p>
    {forecast?.length?<><div>{forecast.map(h=><div className="hour" key={h.isoTime}><Icon name={h.icon}/><b>{h.label}</b><span>{h.temperatureC}°C</span><span>{h.precipitationProbability}% rain</span></div>)}</div>
    {sunset&&<b>Sunset · {formatTime12h(sunset)}</b>}<small>Open-Meteo · {weather?.timezone}</small></>:<p>No hourly forecast available for this window.</p>}
    <button onClick={()=>{setRetry(n=>n+1);close()}}>Refresh</button>
  </Modal>}
 </main>
}
