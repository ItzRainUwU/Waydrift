'use client';

import type { SpiritMood } from '@/types/waydrift';

export type SfxKind = 'pin' | 'unpin' | 'planReady' | 'redrift' | 'lock' | 'tap' | 'surprise' | 'rainShimmer';

const MUTE_KEY = 'waydrift.sfxMuted.v1';
let sharedCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

export function unlockAudio() {
  const ctx = getCtx();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

export function isSfxMuted(): boolean {
  if (typeof window === 'undefined') return false;
  try { return window.localStorage.getItem(MUTE_KEY) === '1' || sessionMute; } catch { return sessionMute; }
}

let sessionMute = false;
export function setSfxMuted(muted: boolean) {
  if (typeof window === 'undefined') return;
  sessionMute = muted;
  try { window.localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch { /* session only */ }
}

function playBellNote(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  peakGain: number
) {
  const now = ctx.currentTime + startOffset;

  // Warm sine fundamental + soft airy octave shimmer (kalimba / cozy sprite feel)
  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const gain1 = ctx.createGain();
  const gain2 = ctx.createGain();

  osc1.type = 'sine';
  osc2.type = 'sine';
  osc1.frequency.setValueAtTime(freq, now);
  osc2.frequency.setValueAtTime(freq * 2, now);

  gain1.gain.setValueAtTime(0.0001, now);
  gain1.gain.exponentialRampToValueAtTime(peakGain, now + 0.01);
  gain1.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  gain2.gain.setValueAtTime(0.0001, now);
  gain2.gain.exponentialRampToValueAtTime(peakGain * 0.18, now + 0.008);
  gain2.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.55);

  osc1.connect(gain1);
  osc2.connect(gain2);
  gain1.connect(ctx.destination);
  gain2.connect(ctx.destination);

  osc1.start(now);
  osc2.start(now);
  osc1.stop(now + duration + 0.02);
  osc2.stop(now + duration * 0.6 + 0.02);
}

// Bright, cute high-register cozy pentatonic scales (C5–G6 range, warm kalimba/sprite feel)
const CUTE_SCALES: Record<SpiritMood, number[]> = {
  idle: [659.25, 739.99, 880.0, 987.77, 1108.73], // Warm A-major pentatonic
  happy: [783.99, 880.0, 1046.5, 1174.66, 1318.51], // Joyful C-major pentatonic
  sunset: [698.46, 783.99, 880.0, 1046.5, 1174.66], // Golden F-major pentatonic
  rain: [523.25, 587.33, 659.25, 783.99, 880.0], // Cozy soft raindrop pentatonic
  thinking: [587.33, 659.25, 783.99, 880.0, 987.77], // Curious G-major pentatonic
};

/**
 * Cute bubbly sprite chirp (soft pure sine + gentle upward pitch pop + tiny airy harmonic).
 * Sounds like a cozy studio companion / kalimba droplet rather than a harsh retro beep.
 */
export function playSpiritSyllable(char: string, mood: SpiritMood = 'idle', rising = false) {
  if (typeof window === 'undefined') return;
  if (isSfxMuted()) return;

  const ctx = getCtx();
  if (!ctx) return;

  try {
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const scale = CUTE_SCALES[mood] ?? CUTE_SCALES.idle;
    const code = char.toLowerCase().charCodeAt(0) || 97;
    let targetFreq = scale[code % scale.length];

    // Gentle cute pitch variation by vowel
    if (/[ei]/i.test(char)) targetFreq *= 1.06;
    else if (/[ou]/i.test(char)) targetFreq *= 0.94;
    if (rising) targetFreq *= 1.15;

    const now = ctx.currentTime;

    // Main bubbly sine droplet with quick playful upward scoop ("bup!")
    const osc = ctx.createOscillator();
    const shimmer = ctx.createOscillator();
    const mainGain = ctx.createGain();
    const shimmerGain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(targetFreq * 0.82, now);
    osc.frequency.exponentialRampToValueAtTime(targetFreq * (rising ? 1.18 : 1.04), now + 0.042);
    osc.frequency.exponentialRampToValueAtTime(targetFreq * 0.98, now + 0.095);

    shimmer.type = 'sine';
    shimmer.frequency.setValueAtTime(targetFreq * 2.0, now);
    shimmer.frequency.exponentialRampToValueAtTime(targetFreq * 2.08, now + 0.05);

    mainGain.gain.setValueAtTime(0.0001, now);
    mainGain.gain.exponentialRampToValueAtTime(0.085, now + 0.01);
    mainGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.105);

    shimmerGain.gain.setValueAtTime(0.0001, now);
    shimmerGain.gain.exponentialRampToValueAtTime(0.016, now + 0.008);
    shimmerGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);

    osc.connect(mainGain);
    shimmer.connect(shimmerGain);
    mainGain.connect(ctx.destination);
    shimmerGain.connect(ctx.destination);

    osc.start(now);
    shimmer.start(now);
    osc.stop(now + 0.115);
    shimmer.stop(now + 0.07);
  } catch {
    // Ignore audio context autoplay errors before first gesture
  }
}

function playSoftTap(ctx: AudioContext) {
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(540, now);
  osc.frequency.exponentialRampToValueAtTime(420, now + 0.048);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.025, now + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.065);
}

/**
 * Cozy kalimba-like chimes for key interactions only (respects user mute setting).
 */
export function playSfx(kind: SfxKind) {
  if (typeof window === 'undefined') return;
  if (isSfxMuted()) return;

  const ctx = getCtx();
  if (!ctx) return;

  try {
    if (kind === 'rainShimmer') {
      // Passive ambient cue: only chime if audio is already unlocked by a user gesture.
      if (ctx.state !== 'running') return;
      playBellNote(ctx, 880.0, 0, 0.32, 0.024); // A5
      playBellNote(ctx, 783.99, 0.16, 0.34, 0.026); // G5
      playBellNote(ctx, 659.25, 0.34, 0.42, 0.024); // E5
      playBellNote(ctx, 587.33, 0.56, 0.52, 0.022); // D5
      return;
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (kind === 'tap') {
      playSoftTap(ctx);
    } else if (kind === 'surprise') {
      playBellNote(ctx, 783.99, 0, 0.14, 0.045); // G5
      playBellNote(ctx, 987.77, 0.055, 0.16, 0.048); // B5
      playBellNote(ctx, 1174.66, 0.11, 0.24, 0.055); // D6
    } else if (kind === 'pin') {
      playBellNote(ctx, 783.99, 0, 0.14, 0.07); // G5
      playBellNote(ctx, 1046.5, 0.055, 0.18, 0.065); // C6
    } else if (kind === 'unpin') {
      playBellNote(ctx, 659.25, 0, 0.13, 0.055); // E5
    } else if (kind === 'lock') {
      playBellNote(ctx, 880.0, 0, 0.12, 0.06); // A5
    } else if (kind === 'planReady') {
      playBellNote(ctx, 659.25, 0, 0.22, 0.065); // E5
      playBellNote(ctx, 783.99, 0.08, 0.24, 0.065); // G5
      playBellNote(ctx, 1046.5, 0.16, 0.36, 0.075); // C6
    } else if (kind === 'redrift') {
      playBellNote(ctx, 739.99, 0, 0.18, 0.06); // F#5
      playBellNote(ctx, 987.77, 0.085, 0.26, 0.065); // B5
    }
  } catch {
    // Never break UI if audio context is blocked before user gesture
  }
}
