import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface CachedClip {
  audio_base64: string;
  mimeType: string;
  provider: 'gemini-tts' | 'elevenlabs';
  model: string;
  voice: string;
  alignment?: unknown;
  normalized_alignment?: unknown;
}

const DEFAULT_GEMINI_TTS_MODELS = [
  'gemini-3.8-flash-lite-tts', // 10 RPD/key (30 RPD across 3 keys)
  'gemini-3.8-flash-tts', // 10 RPD/key (30 RPD across 3 keys)
  'gemini-3.1-flash-tts-preview', // 10 RPD/key (30 RPD across 3 keys)
  'gemini-2.5-flash-preview-tts', // 10 RPD/key (30 RPD across 3 keys)
];

const clips = new Map<string, CachedClip>();
const slotCooldown = new Map<string, number>();
const keyCursorByModel = new Map<string, number>();
let windowStart = 0;
let calls = 0;

function parseEnvList(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function getGeminiKeys(): string[] {
  return Array.from(
    new Set([
      ...parseEnvList(process.env.GEMINI_API_KEYS),
      ...parseEnvList(process.env.GEMINI_API_KEY),
    ])
  );
}

function getGeminiTtsModels(): string[] {
  const configured = parseEnvList(process.env.GEMINI_TTS_MODELS || process.env.GEMINI_TTS_MODEL);
  return configured.length > 0 ? configured : DEFAULT_GEMINI_TTS_MODELS;
}

/**
 * Wraps raw 16-bit signed little-endian mono PCM from Gemini TTS in a standard 44-byte WAV header.
 */
function pcm16ToWavBase64(pcmBase64: string, sampleRate = 24000): string {
  const pcm = Buffer.from(pcmBase64, 'base64');
  const header = Buffer.alloc(44);
  const channels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);

  return Buffer.concat([header, pcm]).toString('base64');
}

function parseSampleRate(mimeType?: string): number {
  const m = mimeType?.match(/rate=(\d+)/i);
  const parsed = m ? Number(m[1]) : 24000;
  return Number.isFinite(parsed) && parsed >= 8000 && parsed <= 96000 ? parsed : 24000;
}

/**
 * Tries 4 Gemini TTS models × all configured GEMINI_API_KEYS (12 slots = 120 RPD).
 * Rotates keys round-robin per model; skips immediately to next key on 429 and next model on 503/timeout.
 */
async function synthesizeWithGeminiTts(text: string): Promise<CachedClip | null> {
  const keys = getGeminiKeys();
  if (keys.length === 0) return null;

  const models = getGeminiTtsModels();
  const voiceName = process.env.GEMINI_TTS_VOICE || 'Aoede';
  const now = Date.now();
  let attempts = 0;
  const maxAttempts = Math.min(8, keys.length * models.length);

  for (const model of models) {
    const startOffset = (keyCursorByModel.get(model) ?? 0) % keys.length;
    keyCursorByModel.set(model, startOffset + 1);
    let skipModel = false;

    for (let i = 0; i < keys.length && !skipModel && attempts < maxAttempts; i++) {
      const keyIdx = (startOffset + i) % keys.length;
      const slotId = `${keyIdx}:${model}`;
      if ((slotCooldown.get(slotId) ?? 0) > now) continue;
      attempts += 1;

      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(keys[keyIdx])}`;
        const res = await fetch(url, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(9500),
          cache: 'no-store',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    text: `Speak warmly, clearly, and naturally like a helpful local travel companion (read only the following):\n${text}`,
                  },
                ],
              },
            ],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
            },
          }),
        });

        if (res.status === 429) {
          // Daily RPD or RPM cap on this key+model -> 10 min cooldown, try next key immediately
          slotCooldown.set(slotId, Date.now() + 10 * 60_000);
          continue;
        }
        if (res.status === 404 || res.status === 400) {
          slotCooldown.set(slotId, Date.now() + 30 * 60_000);
          skipModel = true;
          continue;
        }
        if (res.status >= 500) {
          slotCooldown.set(slotId, Date.now() + 45_000);
          skipModel = true;
          continue;
        }
        if (!res.ok) continue;

        const json = (await res.json()) as {
          candidates?: Array<{
            content?: {
              parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }>;
            };
          }>;
        };
        const inline = json.candidates?.[0]?.content?.parts?.[0]?.inlineData;
        if (!inline?.data) continue;

        const isPcm =
          (inline.mimeType || '').toLowerCase().includes('l16') ||
          (inline.mimeType || '').toLowerCase().includes('pcm');
        const audio_base64 = isPcm
          ? pcm16ToWavBase64(inline.data, parseSampleRate(inline.mimeType))
          : inline.data;
        const mimeType = isPcm ? 'audio/wav' : inline.mimeType || 'audio/wav';

        return {
          audio_base64,
          mimeType,
          provider: 'gemini-tts',
          model,
          voice: voiceName,
        };
      } catch {
        // Timeout or transient network failure -> skip straight to next model
        slotCooldown.set(slotId, Date.now() + 30_000);
        skipModel = true;
      }
    }
  }

  return null;
}

async function synthesizeWithElevenLabs(text: string): Promise<CachedClip | null> {
  if (process.env.VOICE_PROVIDER !== 'elevenlabs') return null;
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return null;

  const voice = process.env.ELEVENLABS_VOICE_ID || 'JBFqnCBsd6RMkjVDRZzb';
  try {
    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}/with-timestamps`,
      {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(9500),
        cache: 'no-store',
        headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, model_id: 'eleven_flash_v2_5' }),
      }
    );
    if (!res.ok) return null;
    const { audio_base64, alignment, normalized_alignment } = await res.json();
    if (!audio_base64) return null;
    return {
      audio_base64,
      mimeType: 'audio/mpeg',
      provider: 'elevenlabs',
      model: 'eleven_flash_v2_5',
      voice,
      alignment,
      normalized_alignment,
    };
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const fail = (status: number) => NextResponse.json({ available: false }, { status });

  const secFetch = req.headers.get('sec-fetch-site');
  if (secFetch && secFetch !== 'same-origin') return fail(403);
  if (!req.headers.get('content-type')?.startsWith('application/json')) return fail(403);

  const parsed = z
    .object({ text: z.string().trim().min(2).max(480) })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400);

  const { text } = parsed.data;
  const cached = clips.get(text);
  if (cached) return NextResponse.json(cached);

  if (Date.now() - windowStart > 60_000) {
    windowStart = Date.now();
    calls = 0;
  }
  if (++calls > 12) return fail(429);

  const clip =
    (await synthesizeWithElevenLabs(text)) || (await synthesizeWithGeminiTts(text));

  if (!clip) return fail(503);

  if (clips.size >= 48) {
    const oldestKey = clips.keys().next().value;
    if (oldestKey) clips.delete(oldestKey);
  }
  clips.set(text, clip);
  return NextResponse.json(clip);
}
