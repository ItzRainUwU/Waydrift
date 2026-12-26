# Waydrift Sunset Spirit

Open ../companion-3d-preview.html in a WebGL 2 browser. The preview bundles Three.js and runs without a local server. Drag or use the arrow keys to rotate. The default voice demo uses browser speech synthesis when available, with approximate mouth cues. Speaking by itself is a silent loop.

## Embedding an ElevenLabs recording

Generate the sample line below using the ElevenLabs MCP text-to-speech tool. Choose a warm, friendly, conversational voice with a gentle pace. Export the MP3 or character-timing JSON, then run from this folder:

    npm run embed-voice -- "C:\path\to\recording.mp3"

Sample: Hi, I'm Waydrift! Rain is coming, so let's grab coffee first. We'll head to the park just in time for sunset.

The standalone preview will offer Play ElevenLabs voice on the next reload. It embeds the recording, not a key, so playback is offline and the mouth follows the existing audio or timestamp cues. Build preserves the saved recording. If publishing, confirm the recording license.

## Using a recording

Load voice accepts audio files that your browser can decode or a JSON response containing MP3 audio_base64 and character alignment from ElevenLabs with-timestamps. Audio is decoded locally. Untimed audio uses volume and spectral changes. Character timing approximates phonemes. Reload to return to browser speech.

Optional generation with Node 20+ from this directory

    npm run voice

Enter an eligible voice ID first, then a restricted text-to-speech key at the hidden prompt. The script also accepts ELEVENLABS_VOICE_ID and ELEVENLABS_API_KEY supplied by the environment. Keep secrets out of browser code. One request generates the fixed sample. Subsequent runs reuse demo-VOICEID.json. Load that file with Load voice. Check voice eligibility and licensing before publishing any recording.

## Integration

waydrift.glb contains a transform rig and mouth/tongue morph targets. It includes Idle, Thinking, Speaking, Rain, Sunset and Success as six-second loops. Use one clip at a time with a Three.js AnimationMixer and crossfade actions. Rain particles, floor shadow, lighting, pointer input and audio belong to the preview.

For live control, use createSpirit from model.mjs or the loaded GLB scene with createRig from rig.mjs. Call rig.pose(elapsedSeconds, mode, gazeX, gazeY, mouthShape, smoothing) on each frame instead of playing an animation mixer on those same nodes. Gaze is in [-1,1], positive up/right. Pass null for the built-in mouth loop or Smile, Ah, Ee, Oh, Oo, Closed, Concern or Grin in Speaking mode. Use 1 - Math.exp(-12 * deltaSeconds) for smoothing.

Run npm install then npm run build in this directory to regenerate the GLB and standalone HTML. The build reimports the GLB and checks clip names, blink movement, morph targets and finite transforms.
