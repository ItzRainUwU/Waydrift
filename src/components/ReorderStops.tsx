import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import type {PlannedStop} from '@/types/waydrift'
import {playSfx} from '@/lib/audio/sfx'
import {Icon,Modal} from './Controls'

export function ReorderStops({stops,apply,close}:{
 stops:PlannedStop[],apply:(ids:string[])=>void,close:()=>void
}){
 const [rows,setRows]=useState(stops)
 const [drag,setDrag]=useState<number|null>(null)
 const [over,setOver]=useState<number|null>(null)
 const [movedId,setMovedId]=useState<string|null>(null)
 const [status,setStatus]=useState('')
 const list=useRef<HTMLOListElement>(null)
 const prevTops=useRef<Map<string,number>>(new Map())
 const movedTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
 useEffect(()=>()=>clearTimeout(movedTimer.current),[])
 useLayoutEffect(()=>{
   if(!prevTops.current.size||!list.current)return
   const reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches
   if(!reduce){
     const items=Array.from(list.current.children) as HTMLElement[]
     for(const el of items){
       const id=el.dataset.stopId
       if(!id)continue
       const oldTop=prevTops.current.get(id)
       if(oldTop===undefined)continue
       const delta=oldTop-el.getBoundingClientRect().top
       if(Math.abs(delta)>0.5){
         el.style.transition='none'
         el.style.transform=`translateY(${delta}px)`
         void el.getBoundingClientRect()
         el.style.transition='transform 190ms cubic-bezier(.22,1,.36,1)'
         el.style.transform=''
       }
     }
   }
   prevTops.current.clear()
 },[rows])
 function move(from:number,to:number){
   if(to===from||to<0||to>=rows.length)return
   if(list.current){
     prevTops.current.clear()
     for(const el of Array.from(list.current.children) as HTMLElement[]){
       if(el.dataset.stopId)prevTops.current.set(el.dataset.stopId,el.getBoundingClientRect().top)
     }
   }
   const next=rows.slice()
   const [item]=next.splice(from,1)
   next.splice(to,0,item)
   setRows(next)
   playSfx('tap')
   clearTimeout(movedTimer.current)
   setMovedId(item.id)
   movedTimer.current=setTimeout(()=>setMovedId(null),380)
   setStatus(item.name+' moved to position '+(to+1))
 }
 function end(){setDrag(null);setOver(null)}
 function rowAt(y:number){
   const items=Array.from(list.current!.children)
   const index=items.findIndex(el=>y<el.getBoundingClientRect().bottom)
   return index<0?items.length-1:index
 }
 return <Modal title="Reorder stops" close={close}>
   <small>Drag a handle or use the arrows. We’ll check travel times and opening hours before you apply the route.</small>
   <ol ref={list} className="ordering">{rows.map((s,i)=><li key={s.id} data-stop-id={s.id}
      className={(drag===i?'dragging':over===i?(drag!<i?'dropAfter':'dropBefore'):'')+(movedId===s.id?' justMoved':'')}>
     <span className="handle" aria-hidden="true"
       onPointerDown={e=>{
         if(!e.isPrimary||e.button!==0)return
         e.currentTarget.setPointerCapture(e.pointerId)
         setDrag(i);setOver(i)
       }}
       onPointerMove={e=>{
         if(drag!==i)return
         const box=list.current!.getBoundingClientRect()
         if(e.clientY<box.top+28)list.current!.scrollTop-=12
         if(e.clientY>box.bottom-28)list.current!.scrollTop+=12
         setOver(rowAt(e.clientY))
       }}
       onPointerUp={e=>{if(drag===i)move(i,rowAt(e.clientY));end()}}
       onPointerCancel={end} onLostPointerCapture={end}><Icon name="grip"/></span>
     <span>{i+1}. {s.name}</span>
     <button aria-label={'Move '+s.name+' up'} aria-disabled={i===0} onClick={()=>move(i,i-1)}><Icon name="up"/></button>
     <button aria-label={'Move '+s.name+' down'} aria-disabled={i===rows.length-1} onClick={()=>move(i,i+1)}><Icon name="down"/></button>
   </li>)}</ol>
   <span className="srOnly" role="status">{status}</span>
   <button className="main" disabled={rows.every((s,i)=>s.id===stops[i].id)} onClick={()=>apply(rows.map(s=>s.id))}>Preview route</button>
 </Modal>
}
