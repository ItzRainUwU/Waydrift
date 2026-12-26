import {mouthFor,decodeVoice} from './voice.mjs';
import * as T from 'three';
import {createSpirit} from './model.mjs';
import {createRig,modes} from './rig.mjs';
const $=s=>document.querySelector(s);
const canvas=$('canvas'), stage=$('#stage'), hint=$('#hint'),tip=hint.textContent;
let renderer;
try{renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true});}
catch(e){hint.textContent='This preview requires WebGL 2. Enable hardware acceleration or open waydrift.glb in a 3D viewer.';throw e;}
const scene=new T.Scene(),cam=new T.OrthographicCamera(-2,2,2,-2,.01,30);
cam.position.set(0,.35,7);cam.lookAt(0,-.09,0);
const spirit=createSpirit(),rig=createRig(spirit);
scene.add(spirit,new T.HemisphereLight(0xfff7f3,0xffe6ea,1.9));
function sun(c,p,x,y,z){
  const light=new T.DirectionalLight(c,p);light.position.set(x,y,z);scene.add(light);return light;
}
sun(0xfff7ea,1.66,3,3,4);sun(0xfff2fd,2.9,-3,4,-2);
sun(0xffc3b7,.75,1,-2,1);
const gold=sun(0xffac46,0,2,1,-1);
const rain=new T.Group();scene.add(rain);
const drop=new T.MeshStandardMaterial({color:'#91a0b9',transparent:true,opacity:.68});
for(let i=0;i<12;i++){
  const d=new T.Mesh(new T.CapsuleGeometry(.014,.10,4,8),drop);
  d.position.x=(i%2?1:-1)*(1.01+(i%5)*.091);d.rotation.z=-.18;
  rain.add(d);
}
function resize(){
  const w=stage.clientWidth,h=stage.clientHeight,aspect=w/h;
  cam.top=Math.max(1.78,1.62/aspect);cam.bottom=-cam.top;
  cam.right=cam.top*aspect;cam.left=-cam.right;cam.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setSize(w,h);
  $('#shadow').style.top=(50+72/cam.top)+'%';
}
new ResizeObserver(resize).observe(stage);resize();
let mode='Idle',time=0,prev=0,drag=null,px=0,py=0,yaw=0,pitch=0,paused=false;
let speech=null,start=0,offset=0,timeout,token=0;
const voice=$('#voice'),synth=window.speechSynthesis;
let ctx,clip,source,clipStart;
const embeddedVoice=$('#elevenlabs-demo');
let loading=false,useEmbedded=!!embeddedVoice?.textContent.trim();
function voiceLabel(){return clip?'Replay voice':useEmbedded?'Play ElevenLabs voice':'Play voice demo';}
function stop(){
  token++;clearTimeout(timeout);
  if(speech)synth.cancel();
  if(source){source.onended=null;source.stop();source.disconnect();source=null;}
  speech=null;loading=false;voice.textContent=voiceLabel();hint.textContent=tip;
}
function pause(flag){paused=flag;$('#pause').textContent=flag?'Resume':'Pause';}
function select(next){
  stop();mode=next;pause(false);
  for(const b of $('#modes').children)b.setAttribute('aria-pressed',b.textContent===mode);
}
for(const m of modes){
  const btn=document.createElement('button');btn.textContent=m;
  btn.onclick=()=>select(m);$('#modes').append(btn);
}
select('Idle');
$('#reset').onclick=()=>{px=py=yaw=pitch=0;};
$('#pause').onclick=()=>{if(speech||source||loading)stop();pause(!paused);};
canvas.onpointerdown=e=>{drag=[e.clientX,e.clientY,yaw,pitch];canvas.setPointerCapture(e.pointerId);};
canvas.onlostpointercapture=()=>{drag=null;};
canvas.onpointermove=e=>{
  if(drag){
    yaw=drag[2]+(e.clientX-drag[0])*.009;
    pitch=T.MathUtils.clamp(drag[3]+(e.clientY-drag[1])*.008,-1.25,1.25);
  }else{
    px=T.MathUtils.clamp((e.offsetX/canvas.clientWidth-.5)*3,-1,1);
    py=T.MathUtils.clamp((.5-e.offsetY/canvas.clientHeight)*3,-1,1);
  }
};
canvas.onpointerleave=()=>{px=py=0;};
canvas.onkeydown=e=>{
  if(!e.key.startsWith('Arrow'))return;
  e.preventDefault();
  yaw+=e.key==='ArrowRight'?.18:e.key==='ArrowLeft'?-.18:0;
  pitch=T.MathUtils.clamp(pitch+(e.key==='ArrowUp'?-.12:e.key==='ArrowDown'?.12:0),-1.25,1.25);
};
const line="Hi, I'm Waydrift! Rain is coming, so let's grab coffee first. We'll head to the park just in time for sunset.";
$('#fileBtn').onclick=()=>$('#file').click();
$('#file').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  e.target.value='';select('Idle');clip=null;useEmbedded=false;const id=token;
  try{
    ctx??=new AudioContext();await ctx.resume();
    const decoded=await decodeVoice(ctx,file);
    if(id!==token)return;
    clip=decoded;voice.click();
  }catch{
    if(id===token){stop();hint.textContent='Choose playable audio or an ElevenLabs JSON with audio and character timings.';}
  }
};
voice.onclick=async()=>{
  if(speech||source||loading){select('Idle');return;}
  select('Speaking');
  const id=token;
  if(useEmbedded&&!clip){
    loading=true;voice.textContent='Cancel';hint.textContent='Loading ElevenLabs voice…';
    try{
      ctx??=new AudioContext();await ctx.resume();
      const data=JSON.parse(embeddedVoice.textContent);
      const file=new File([Uint8Array.from(atob(data.base64),c=>c.charCodeAt(0))],data.name);
      const decoded=await decodeVoice(ctx,file);
      if(id!==token)return;
      clip=decoded;loading=false;
    }catch{
      if(id===token){useEmbedded=false;select('Idle');hint.textContent='Could not decode the ElevenLabs recording. Load another audio file or try the browser voice.';}
      return;
    }
  }
  if(clip){
    ctx.resume();source=ctx.createBufferSource();source.buffer=clip.buffer;
    source.connect(ctx.destination);clipStart=ctx.currentTime;source.start();
    source.onended=()=>{if(token===id)select('Idle');};
    voice.textContent='Stop voice';hint.textContent='Playing local voice · Audio stays on this device';
    return;
  }
  function fallback(){
    if(id!==token)return;
    stop();hint.textContent='Voice unavailable on this device. Showing the silent speaking loop.';
  }
  if(!synth||!window.SpeechSynthesisUtterance)return fallback();
  speech=new SpeechSynthesisUtterance(line);
  speech.lang='en-US';speech.rate=.98;speech.pitch=1.09;
  voice.textContent='Stop voice';hint.textContent='Starting voice…';
  start=0;offset=0;
  timeout=setTimeout(fallback,5000);
  speech.onstart=()=>{if(id===token){clearTimeout(timeout);start=performance.now();hint.textContent=line;}};
  speech.onboundary=e=>{
    if(id===token&&e.name==='word'){offset=e.charIndex;start=performance.now();}
  };
  speech.onend=()=>{if(id===token)select('Idle');};
  speech.onerror=fallback;synth.speak(speech);
};
function phoneme(now){
  if(source)return clip.at(ctx.currentTime-clipStart+.036);
  if(!speech)return null;
  if(!start)return 'Closed';
  const c=line[(offset+Math.floor((now-start)*.013))%line.length].toLowerCase();
  return mouthFor(c);
}
function frame(now){
  const dt=Math.min(.085,(now-prev)*.001);prev=now;
  if(!paused){
    time+=dt;rig.pose(time,mode,px,py,phoneme(now),1-Math.exp(-dt*12));
    rain.visible=mode==='Rain';
    rain.children.forEach((d,i)=>{d.position.y=1.35-((time*1.35+i*.479)%2.7);});
    gold.intensity=mode==='Sunset'?3:0;
    $('#shadow').style.opacity=.83-rig.n.Float.position.y*1.5;
  }
  spirit.rotation.set(pitch,yaw,0,'YXZ');
  renderer.render(scene,cam);
}
renderer.setAnimationLoop(frame);
window.addEventListener('pagehide',stop);
