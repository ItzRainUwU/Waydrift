'use client'

import {memo,useEffect,useRef,useState} from 'react'

const pauseKey='waydrift.parkPaused'

// Keep the film independent of the companion's per-character updates.
export const ParkScene=memo(function ParkScene({active}:{active:boolean}){
  const film=useRef<HTMLVideoElement>(null)
  const [paused,setPaused]=useState<boolean|null>(null)
  const [inView,setInView]=useState(false)
  const [failed,setFailed]=useState(false)

  useEffect(()=>{
    const video=film.current!
    // The banner has its own playback control, separate from UI motion.
    let saved=null
    try{saved=localStorage.getItem(pauseKey)}catch{}
    const saveData=(navigator as Navigator & {connection?:{saveData?:boolean}}).connection?.saveData
    setPaused(saved===null ? Boolean(saveData) : saved==='1')
    let visible=false
    const sync=()=>setInView(visible&&!document.hidden)
    const observer=new IntersectionObserver(([entry])=>{
      visible=entry.isIntersecting
      sync()
    })
    document.addEventListener('visibilitychange',sync)
    observer.observe(video)
    return ()=>{
      observer.disconnect()
      document.removeEventListener('visibilitychange',sync)
      video.pause()
    }
  },[])

  const playing=active&&inView&&paused===false&&!failed
  useEffect(()=>{
    const video=film.current!
    if(!playing){video.pause();return}
    let current=true
    video.muted=true
    if(!video.src)video.src='/assets/images/park-breeze.mp4'
    video.play().catch(error=>{
      if(!current)return
      if(error.name==='NotAllowedError')setPaused(true)
      else if(error.name!=='AbortError')setFailed(true)
    })
    return ()=>{current=false}
  },[playing])

  const label=paused?'Play park animation':'Pause park animation'
  return <>
    <div className="parkScene" aria-hidden="true" data-playing={playing}>
      <div className="parkFrame">
        <video autoPlay={playing} muted loop playsInline preload="none" ref={film} disablePictureInPicture
          onPlaying={e=>e.currentTarget.classList.add('visibleFilm')}
          onError={()=>setFailed(true)} hidden={failed}/>
        <svg viewBox="0 0 1280 720" fill="#ffdaa0">
          <g className="parkWater" fill="#fff9da">
            <path d="M341 451h77l-34 2zm56 9h57l-28 2zm-49 8h38l-20 2z"/>
            <path d="M389 456h65l-26 2zm-64 8h50l-29 2zm59 10h29l-15 1z"/>
          </g>
          <g className="parkLights">
            <path d="M673 402h3v8h-3zm20 19h3v8h-3zm182-25h5v15h-5zm25 56h4v17h-4zm29-2h6v21h-6zm36 0h7v23h-7zm149-31h11v30h-11zm27 53h10v29h-10z"/>
            <path d="M683 402h3v8h-3zm-10 37h3v8h-3zm215-43h4v15h-4zm-12 28h4v16h-4zm71 26h5v22h-5zm38 1h7v23h-7zm156-76h10v22h-10zm27 46h10v28h-10z"/>
          </g>
        </svg>
      </div>
    </div>
    {paused!==null&&!failed&&<button className="parkControl" type="button" title={label} aria-label={label}
      onClick={()=>{
        setPaused(!paused)
        try{localStorage.setItem(pauseKey,paused?'0':'1')}catch{}
      }}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
        <path d={paused?'M8 5v14l11-7z':'M7 6h3.5v12H7zm6.5 0H17v12h-3.5z'}/>
      </svg>
    </button>}
  </>
})
