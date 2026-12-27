import {useState} from 'react'
import {splitBudget} from '@/lib/trip'
import {Modal} from './Controls'

export function Budget({total,people,currency,close,apply}:{
 total:string,people:number,currency?:string,close:()=>void,apply:(amount:string,count:number)=>void
}){
 const [amount,setAmount]=useState(total)
 const [count,setCount]=useState(String(people))
 const size=Number(count)
 const valid=Number.isInteger(size)&&size>=1&&size<=99
 const fmt=currency?new Intl.NumberFormat('en',{style:'currency',currency}):new Intl.NumberFormat('en',{maximumFractionDigits:2})
 const digits=fmt.resolvedOptions().maximumFractionDigits??2
 return <Modal title="Trip budget" close={close}>
   <form className="settings" onSubmit={e=>{e.preventDefault();if(valid)apply(amount,size)}}>
    <label>Travelers<input type="number" min="1" max="99" step="1" required value={count} onChange={e=>setCount(e.target.value)}/></label>
    <label>{size>1?'Group budget':'Spending limit'} in {currency||'the trip currency'}
      <input type="number" min="0" max="99999999999" step={10**-digits} value={amount} onChange={e=>setAmount(e.target.value)} placeholder="Flexible"/>
    </label>
    {valid&&size>1&&amount&&Number(amount)>=0&&<output className="budgetSplit">{fmt.format(Number(splitBudget(amount,size,currency||'USD')))} per person</output>}
    <small>{!currency&&'A limit entered here overrides your request. '}Split equally across travelers, rounded down to the trip currency’s precision. Transport is separate.</small>
    <button className="main">Apply</button>
    <button type="button" disabled={!valid} onClick={()=>apply('',size)}>{currency?'Keep it flexible':'Use budget from request'}</button>
   </form>
 </Modal>
}
