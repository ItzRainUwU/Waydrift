// Offline preview companion. Only this explicit CLI command contacts ElevenLabs.
import {readFile,writeFile} from 'node:fs/promises';
import {createInterface} from 'node:readline/promises';
import {Writable} from 'node:stream';
import {readTimings} from './voice.mjs';

const line="Hi, I'm Waydrift! Rain is coming, so let's grab coffee first. We'll head to the park just in time for sunset.";
const model='eleven_flash_v2_5';
async function prompt(label,hidden=false){
  if(!process.stdin.isTTY)throw Error('Run this command in an interactive terminal.');
  process.stdout.write(label);
  const silent=new Writable({write(chunk,encoding,done){done();}});
  const rl=createInterface({input:process.stdin,output:hidden?silent:process.stdout,terminal:true,historySize:0});
  try{return (await rl.question('')).trim();}
  finally{rl.close();if(hidden)process.stdout.write('\n');}
}
async function main(){
  const voice=process.env.ELEVENLABS_VOICE_ID||await prompt('ElevenLabs voice ID (choose an API-eligible voice): ');
  if(!/^[a-zA-Z0-9_-]{6,64}$/.test(voice)||voice.startsWith('sk_'))throw Error('Expected a voice ID.');
  const file=new URL('./demo-'+voice+'.json',import.meta.url);
  const done=()=>console.log('In the preview, choose Load voice and open demo-'+voice+'.json');
  try{
    const cached=JSON.parse(await readFile(file,'utf8'));
    readTimings(cached);console.log('Using cached recording.');return done();
  }catch(e){if(e.code!=='ENOENT')throw Error('Existing recording could not be read. Check it before regenerating.');}
  console.log('One request to ElevenLabs, '+line.length+' characters.\n'+line);
  const key=process.env.ELEVENLABS_API_KEY||await prompt('Restricted API key (hidden, Enter cancels): ',true);
  if(!key)return;
  const res=await fetch('https://api.elevenlabs.io/v1/text-to-speech/'+voice+'/with-timestamps',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(35000),
    headers:{'xi-api-key':key,'Content-Type':'application/json'},
    body:JSON.stringify({text:line,model_id:model})
  });
  if(!res.ok)throw Error('ElevenLabs returned HTTP '+res.status+'. Check voice eligibility, TTS permission and credits.');
  const {audio_base64,alignment,normalized_alignment}=await res.json();
  const clip={audio_base64,alignment,normalized_alignment};
  readTimings(clip);
  await writeFile(file,JSON.stringify(clip),{flag:'wx',mode:0o600});
  done();
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
