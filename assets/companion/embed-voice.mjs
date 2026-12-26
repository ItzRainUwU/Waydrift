import {readFile,writeFile} from 'node:fs/promises';
import {basename,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readTimings} from './voice.mjs';

const saved=new URL('./voice-demo.embed.json',import.meta.url);
const preview=new URL('../companion-3d-preview.html',import.meta.url);
const marker=/<script type="application\/json" id="elevenlabs-demo">[\s\S]*?<\/script>/;

export function embedVoice(html,data){
  if(!marker.test(html))throw Error('Voice slot not found in the preview.');
  const payload=data?JSON.stringify(data).replace(/</g,'\\u003c'):'';
  return html.replace(marker,()=>`<script type="application/json" id="elevenlabs-demo">${payload}</script>`);
}
export async function savedVoice(){
  try{return JSON.parse(await readFile(saved,'utf8'));}
  catch(e){if(e.code==='ENOENT')return null;throw e;}
}

async function main(){
  const path=process.argv[2];
  if(!path)throw Error('Usage: npm run embed-voice -- <ElevenLabs recording.mp3 or timestamps.json>');
  const ext=extname(path).toLowerCase();
  if(!['.mp3','.wav','.m4a','.ogg','.json'].includes(ext))throw Error('Choose an audio file or ElevenLabs timing JSON.');
  const bytes=await readFile(path);
  if(!bytes.length)throw Error('Recording is empty.');
  if(ext==='.json')readTimings(JSON.parse(bytes.toString('utf8')));
  const data={name:'elevenlabs-demo'+ext,base64:bytes.toString('base64')};
  const html=embedVoice(await readFile(preview,'utf8'),data);
  await writeFile(saved,JSON.stringify(data));
  await writeFile(preview,html);
  console.log('Embedded '+basename(path)+' into assets/companion-3d-preview.html. Open the preview and choose Play ElevenLabs voice.');
}
if(process.argv[1]&&fileURLToPath(import.meta.url).toLowerCase()===process.argv[1].toLowerCase()){
  main().catch(e=>{console.error(e.message);process.exitCode=1;});
}
