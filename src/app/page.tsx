'use client'

import {useEffect,useRef,useState} from 'react'
import {useWaydrift} from '@/hooks/useWaydrift'
import {WAYDRIFT_MAP_CONFIG as config} from '@/lib/mapConfig'
import {Spirit} from '@/components/Spirit'
import {Icon,Modal,checked,dateLabel} from '@/components/Controls'
import {isSfxMuted,setSfxMuted} from '@/lib/audio/sfx'
import {Budget} from '@/components/Budget'
import {SharedTrip} from '@/components/SharedTrip'
import {readShare} from '@/lib/trip'
import Explore from '@/components/Explore'
import {DayView} from '@/components/DayView'
import type {TravelMode} from '@/types/waydrift'
import 'maplibre-gl/dist/maplibre-gl.css'
import './explore.css'

const examples=config.globalExamples
type Settings={people:number,date:string,startTime:string,duration:string,budget:string,mode:TravelMode|''}
const defaults:Settings={people:1,date:'',startTime:'',duration:'',budget:'',mode:''}
const modes={walking:'Walk',cycling:'Cycle',driving:'Drive'}
type Menu='saved'|'how'|'when'|'budget'|'mode'|null

export default function HomePage(){
 const wd=useWaydrift()
 const [share,setShare]=useState('')
 const [tone,setTone]=useState('apricot')
 const [writing,setWriting]=useState(false)
 const {plan,isPlanning,clarifyState}=wd
 const [menu,setMenu]=useState<Menu>(null)
 const [prompt,setPrompt]=useState<string>('')
 const [index,setIndex]=useState(0)
 const [prefs,setPrefs]=useState(defaults)
 const [notice,setNotice]=useState('')
 const [muted,setMuted]=useState(false)
 const field=useRef<HTMLTextAreaElement>(null)
 useEffect(()=>{
   setMuted(isSfxMuted())
   try{setTone(localStorage.getItem('waydrift.tone')||'apricot')}catch{}
   function syncHash(){
     setShare(location.hash.startsWith('#trip=')?location.hash:'')
     window.scrollTo(0,0)
   }
   syncHash()
   window.addEventListener('hashchange',syncHash)
   return ()=>window.removeEventListener('hashchange',syncHash)
 },[])
 function changeTone(value:string){
    setTone(value)
    try{localStorage.setItem('waydrift.tone',value)}catch{}
 }
 function leaveShare(){
   history.replaceState(null,'',location.pathname+location.search)
   setShare('');home();window.scrollTo(0,0)
 }
 function toggleSound(){
   const next=!muted
   setMuted(next);setSfxMuted(next)
   notify(next?'UI chimes muted.':'UI chimes on.')
 }
 const toastTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
 function notify(note:string){
   clearTimeout(toastTimer.current)
   setNotice(note)
   toastTimer.current=setTimeout(()=>setNotice(''),4000)
 }
 function home(edit=false){
   if(!edit)setWriting(false)
   if(wd.isRedrifting)return
   wd.resetToHome();setMenu(null);setNotice('')
   requestAnimationFrame(()=>field.current?.focus())
 }
 useEffect(()=>{
   function beforeBack(){wd.stopSpeaking()}
   window.addEventListener('pagehide',beforeBack)
   return ()=>window.removeEventListener('pagehide',beforeBack)
 },[wd.stopSpeaking])
 useEffect(()=>{
   if(isPlanning||writing||clarifyState)window.scrollTo(0,0)
 },[isPlanning,writing,clarifyState])
 useEffect(()=>{
   const el=field.current
   if(!el)return
   function fit(){
     if(!el)return
     el.style.height='auto';el.style.height=Math.min(el.scrollHeight+2,200)+'px'
   }
   fit()
   window.addEventListener('resize',fit)
   return ()=>window.removeEventListener('resize',fit)
 },[prompt,plan,isPlanning,clarifyState,writing])
 function submit(){
   if(!prompt.trim())return
   wd.stopSpeaking();wd.submitPlan({prompt:prompt.trim(),partySize:prefs.people,date:prefs.date||undefined,startTime:prefs.startTime||undefined,
     durationHours:prefs.duration?Number(prefs.duration):undefined,budget:prefs.budget?Number(prefs.budget):undefined,mode:prefs.mode||undefined})
 }
 const close=()=>setMenu(null)
 const timeLabel=[prefs.date?dateLabel(prefs.date):'',prefs.startTime,prefs.duration?prefs.duration+'h':''].filter(Boolean).join(' · ')
 if(share)return <><header><button id="home" onClick={leaveShare}><img src="/assets/brand/waydrift-logo.svg" alt=""/>Waydrift</button></header><SharedTrip day={readShare(share)} close={leaveShare}/></>
 return <div data-tone={tone} className={plan?'active':''}>
  <header>
    <button id="home" onClick={()=>home()} aria-label="Waydrift home"><img src="/assets/brand/waydrift-logo.svg" alt=""/>Waydrift</button>
    <nav>{!plan&&!writing&&!isPlanning&&!clarifyState&&<button className="switchView" onClick={()=>{home();setWriting(true)}}><Icon name="agent-trace"/>Ask Waydrift</button>}<button id="how" onClick={()=>setMenu('how')}>How it works</button><button id="saved" disabled={isPlanning} onClick={()=>setMenu('saved')}><Icon name="bookmark"/>Saved plans</button><button className="sfxToggle" aria-label={muted?'Unmute UI chimes':'Mute UI chimes'} aria-pressed={!muted} title={muted?'UI chimes muted':'UI chimes on'} onClick={toggleSound}><Icon name={muted?'stop':'sound'}/></button></nav>
  </header>
  <Explore tone={tone} changeTone={changeTone} how={()=>setMenu('how')} wd={wd} active={!plan&&!writing&&!isPlanning&&!clarifyState} ask={()=>{wd.resetToHome();setWriting(true)}} notify={notify}/>
  {plan?<DayView wd={wd} home={()=>home(true)} notify={notify}/>:!writing&&!isPlanning&&!clarifyState?null:<main id="start">
   {writing&&!isPlanning&&!clarifyState&&<button className="backBuilder" onClick={()=>home()}><Icon name="left"/>Explore places</button>}
   <div className="ask">
    <Spirit mood={wd.spiritMood} speaking={false}/>
    {isPlanning?<section className="waiting" aria-busy="true">
       <h1>Planning your day</h1>
       <div className="paper">
         <p role="status">{wd.statusMessage}</p>
         <div className="progress"/>
         {wd.traceSteps.slice(-3).map((step,i)=><div className="done" key={i}><Icon name="check"/>{step.label}</div>)}
         <button onClick={wd.cancelPlan}>Cancel</button>
       </div>
    </section>:clarifyState?<section className="waiting">
      <h1>Which {clarifyState.query}?</h1>
      <div className="paper">
        {clarifyState.candidates.map(area=><button className="choice" key={area.id} onClick={()=>wd.resolveAmbiguity(area)}><Icon name="pin-stop"/>{area.displayName}</button>)}
        <button onClick={()=>home(true)}>Edit my request</button>
      </div>
    </section>:<>
     <h1>Where to today?</h1>
     <p>Tell me where, how long, and what you’re in the mood for.</p>
     <form id="paper" onSubmit={e=>{e.preventDefault();submit()}}>
      <div className="line"><Icon name="pin-stop"/>
       <textarea ref={field} id="request" aria-label="Describe your day" placeholder={examples[0].prompt} value={prompt} maxLength={500} minLength={2} rows={1} required
        onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();e.currentTarget.form?.requestSubmit()}}}
        onChange={e=>setPrompt(e.target.value)}/>
      </div>
      <div className="bar">
       <button type="button" id="when" onClick={()=>setMenu('when')}><Icon name="clock-window"/>{timeLabel||'Date & time'}</button>
       <button type="button" id="cost" onClick={()=>setMenu('budget')}><Icon name="budget-wallet"/>{prefs.people>1?(prefs.budget||'Budget')+' for '+prefs.people:prefs.budget||'Budget'}</button>
       <button type="button" onClick={()=>setMenu('mode')}><Icon name={prefs.mode==='walking'?'walk':'route-optimize'}/>{prefs.mode?modes[prefs.mode]:'Travel'}</button>
       <button className="main" id="go" disabled={prompt.trim().length<2}>Plan my day<Icon name="arrow"/></button>
      </div>
     </form>
     {wd.errorState&&<div role="alert" className="error paper">
       <div className="spread"><span>{wd.errorState.message}</span><button onClick={submit}>Retry</button></div>
       {wd.errorState.suggestions.length>0&&<div className="inline errorSuggestions">
         {wd.errorState.suggestions.map(s=><button key={s} type="button" className="quiet" onClick={()=>{setPrompt(s);field.current?.focus()}}>{s}</button>)}
       </div>}
     </div>}
     <button id="another" onClick={()=>{setPrompt(examples[index].prompt);setIndex((index+1)%examples.length);setPrefs(defaults);wd.resetToHome();field.current?.focus()}}><Icon name="redrift"/>{prompt?'Try another idea':'Try a Bengaluru afternoon'}</button>
    </>}
   </div>
  </main>}
  {menu==='how'&&<Modal title="How Waydrift plans your day" close={close}>
    <p>Choose a destination, pick interests, and pin places on the map. Or select Ask Waydrift to describe your day in one sentence.</p>
    <p>Waydrift checks opening hours, rain and sunset, then puts the stops in an order that reduces backtracking.</p>
    <p>Use Reorder to move stops or Re-drift to adjust for weather, delays or cost. Protect favorite stops, preview the route and undo a change anytime before the next edit.</p>
    <small>Place data comes from OpenStreetMap. Prices and travel times are estimates. Confirm opening hours before leaving. Your saved plans stay in this browser.</small>
    <button className="main" onClick={close}>Got it</button>
  </Modal>}
  {menu==='saved'&&<Modal title="Saved plans" close={close}>
    {!wd.savedPlans.length?<><p>No saved plans yet. Generate a day plan and tap <b>Save</b> to keep a copy on this device.</p><button className="main" onClick={close}>Start exploring</button></>:wd.savedPlans.map(({plan:p})=><div key={p.id} className="savedRow">
      <button onClick={()=>{wd.stopSpeaking();wd.loadSavedPlan(p.id);setPrompt(p.request.rawPrompt);setPrefs(defaults);close();notify('Opened saved plan. Tap Forecast to refresh weather.')}}><b>{p.title}</b><small>{dateLabel(p.request.date)} · {p.stops.length} stops · {p.request.mode}{p.stops[0]?` · Starts at ${p.stops[0].name}`:''}</small><small>Weather checked {checked(p)}</small></button>
      <button aria-label={'Remove '+p.title} onClick={()=>{try{wd.deleteSavedPlan(p.id);notify('Removed saved plan.')}catch{notify('Could not remove plan')}}}><Icon name="x"/></button>
    </div>)}
  </Modal>}
  {menu==='budget'&&<Budget close={close} total={prefs.budget} people={prefs.people} apply={(budget,people)=>{setPrefs({...prefs,budget,people});close()}}/>}
  {menu&&['when','mode'].includes(menu)&&<Modal title={menu==='when'?'When are you going?':'How will you travel?'} close={close}>
   <form className="settings" onSubmit={e=>{
      e.preventDefault()
      const updates=Object.fromEntries(new FormData(e.currentTarget))
      setPrefs({...prefs,...updates});close()
   }}>
    {menu==='when'?<>
      <label>Date at destination<input type="date" name="date" defaultValue={prefs.date}/></label>
      <label>Local start time<input type="time" name="startTime" defaultValue={prefs.startTime}/></label>
      <label>Hours available<input type="number" name="duration" min={2} max={12} step={0.5} placeholder="2 to 12 hours" defaultValue={prefs.duration}/></label>
    </>:
     <label>Travel between stops<select name="mode" defaultValue={prefs.mode}><option value="">Use my request</option>{Object.entries(modes).map(([key,name])=><option value={key} key={key}>{name}</option>)}</select></label>}
    <small>These settings take priority over the text. Leave blank to use your request.</small>
    <button className="main">Apply</button>
    <button type="button" onClick={()=>{setPrefs({...prefs,...(menu==='when'?{date:'',startTime:'',duration:''}:{mode:''})});close()}}>Clear</button>
   </form>
  </Modal>}
  {notice&&<div className="toast" role="status">{notice}</div>}
 </div>
}
