import {writeFile,readFile} from 'node:fs/promises';
import {embedVoice,savedVoice} from './embed-voice.mjs';
import {createRequire} from 'node:module';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createSpirit} from './model.mjs';
import {makeClips,createRig,modes} from './rig.mjs';
import {AnimationMixer} from 'three';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const esbuild=require('esbuild');
globalThis.FileReader=class {
  async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend?.();}
};
const model=createSpirit(),animations=makeClips(model);
createRig(model).pose(0);
const data=await new GLTFExporter().parseAsync(model,{binary:true,animations,trs:true});
const parsed=await new GLTFLoader().parseAsync(data,'');
assert.deepEqual(parsed.animations.map(c=>c.name),modes);
const mixer=new AnimationMixer(parsed.scene);
for(const clip of parsed.animations){
  const action=mixer.clipAction(clip).play();
  for(const t of [0,.25,1.42,3.3,5.9]){
    mixer.setTime(t);parsed.scene.updateMatrixWorld(true);
    parsed.scene.traverse(o=>{
      assert.ok(o.matrixWorld.elements.every(Number.isFinite));
      if(o.morphTargetInfluences)assert.ok(o.morphTargetInfluences.every(Number.isFinite));
    });
    if(t===1.42)assert.ok(parsed.scene.getObjectByName('EyeL').scale.y<.25);
  }
  action.stop();
}
assert.equal(parsed.scene.getObjectByName('Mouth').morphTargetDictionary.Grin,6);
await writeFile('waydrift.glb',new Uint8Array(data));
console.log('GLB round trip passed',data.byteLength,modes);
const result=await esbuild.build({entryPoints:['preview.mjs'],bundle:true,minify:true,write:false,legalComments:'inline'});
const html=embedVoice(await readFile('preview.html','utf8'),await savedVoice());
const license=await readFile('node_modules/three/LICENSE','utf8');
await writeFile('../companion-3d-preview.html',html.replace('<!--bundle-->',()=>'<script>/*\n'+license+'*/\n'+result.outputFiles[0].text+'</script>'));

