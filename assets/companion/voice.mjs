// Character timings come from ElevenLabs' with-timestamps response, in seconds.
// This is an approximation of articulation, not a phonetic transcription.
export function mouthFor(c){
  if(!c || /[mbp\s.,!'?]/i.test(c))return 'Closed';
  if(/o/i.test(c))return 'Oh';
  if(/[uw]/i.test(c))return 'Oo';
  if(/[iey]/i.test(c))return 'Ee';
  if(/[arh]/i.test(c))return 'Ah';
  return 'Smile';
}
export function readTimings(data){
  const timing=data.normalized_alignment||data.alignment;
  const chars=timing?.characters,starts=timing?.character_start_times_seconds,ends=timing?.character_end_times_seconds;
  if(!data.audio_base64 || !Array.isArray(chars)||!chars.length||
     starts?.length!==chars.length||ends?.length!==chars.length||
     !chars.every((c,i)=>typeof c==='string'&&Number.isFinite(starts[i])&&Number.isFinite(ends[i])&&
       starts[i]>=0&&ends[i]>=starts[i]&&(!i||starts[i]>=starts[i-1])))throw Error('Missing speech timing data');
  return time=>{
    let lo=0,hi=chars.length;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(starts[mid]<=time)lo=mid+1;else hi=mid;
    }
    return lo&&time<ends[lo-1]?mouthFor(chars[lo-1]):'Closed';
  };
}
export async function decodeVoice(ctx,file){
  let bytes,at;
  if(/\.json$/i.test(file.name)){
    const data=JSON.parse(await file.text());
    at=readTimings(data);
    bytes=Uint8Array.from(atob(data.audio_base64),c=>c.charCodeAt(0)).buffer;
  }else bytes=await file.arrayBuffer();
  const buffer=await ctx.decodeAudioData(bytes);
  // Short-window loudness and spectral balance for untimed recordings.
  if(!at){
    const samples=buffer.getChannelData(0),rate=buffer.sampleRate;
    at=time=>{
      let sum=0,change=0;
      const begin=Math.max(1,Math.floor((time-.015)*rate)),end=Math.min(samples.length,begin+Math.floor(.047*rate));
      for(let i=begin;i<end;i++){
        sum+=samples[i]**2;change+=(samples[i]-samples[i-1])**2;
      }
      const rms=Math.sqrt(sum/Math.max(1,end-begin));
      if(rms<.009)return 'Closed';
      if(change/sum>.095)return 'Ee';
      if(rms<.035)return 'Oo';
      return rms>.083?'Ah':'Oh';
    };
  }
  return {buffer,at};
}
