import {z} from 'zod'

const key='waydrift.planner.v1'
const label=z.string().min(1).max(500)
const settings=z.object({
 area:z.object({
   id:label,name:label,city:z.string(),country:z.string(),region:z.string().optional(),displayName:label,
   countryCode:z.string(),lat:z.number().min(-90).max(90),lng:z.number().min(-180).max(180),
   currencyCode:z.string().regex(/^[A-Z]{3}$/),currencySymbol:label,source:z.enum(['photon','nominatim']),
 }),
 mode:z.enum(['walking','cycling','driving']),
 vibes:z.array(z.enum(['coffee','museum','food','park','bookshop','viewpoint','thrift','other'])).max(8),
 time:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
 hours:z.number().min(2).max(12),people:z.number().int().min(1).max(99),
 total:z.string().regex(/^(?:\d+(?:\.\d{1,3})?)?$/)
})
export function loadPlanner(){
 try{return settings.parse(JSON.parse(localStorage.getItem(key)??'null'))}catch{return null}
}
export function rememberPlanner(value:z.infer<typeof settings>){
 try{localStorage.setItem(key,JSON.stringify(settings.parse(value)))}catch{/* Storage may be disabled. */}
}

export function destinationLight(date:Date,timezone?:string){
 let hour=date.getHours()
 if(timezone){
   try{hour=Number(new Intl.DateTimeFormat('en-GB',{hour:'2-digit',hourCycle:'h23',timeZone:timezone}).format(date))}catch{/* Use the local clock for an unknown time zone. */}
 }
 return hour<6||hour>=19?'night':hour<12?'morning':hour<16?'afternoon':'evening'
}
