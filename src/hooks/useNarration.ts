'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { SpiritMood } from '@/types/waydrift';
import { mouthFor } from '../../assets/companion/voice.mjs';
import { playSpiritSyllable, unlockAudio } from '@/lib/audio/sfx';

let mouth: () => string | null = () => null;
export const currentMouth = () => mouth();

/**
 * Cozy companion speech-blip & bouncy typewriter dialogue engine.
 * Zero API latency, zero TTS cost, works 100% offline, and syncs the 3D Sunset Spirit's
 * mouth shapes (`Closed / Ah / Oh / Oo / Ee / Smile`) cleanly to every spoken syllable.
 */
export function useNarration() {
  const [isSpeaking, setSpeaking] = useState(false);
  const [spokenText, setSpokenText] = useState('');
  const [dialogueKey, setDialogueKey] = useState(0);
  const [voiceStatus, setStatus] = useState('');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeIdRef = useRef(0);

  const stopSpeaking = useCallback(() => {
    activeIdRef.current += 1;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    mouth = () => null;
    setSpeaking(false);
    setStatus('');
  }, []);

  useEffect(() => stopSpeaking, [stopSpeaking]);

  const play = useCallback(
    (content: string, mood: SpiritMood = 'idle') => {
      const text = content.trim().slice(0, 480);
      if (!text) return;

      stopSpeaking();
      // Unlock Web Audio synchronously inside the user gesture before timers run
      unlockAudio();
      const runId = activeIdRef.current;
      setDialogueKey((k) => k + 1);

      setSpeaking(true);
      setStatus('Talking');
      setSpokenText('');

      let idx = 0;
      let letterStreak = 0;

      const step = () => {
        if (activeIdRef.current !== runId) return;

        idx += 1;
        const ch = text[idx - 1] || '';
        setSpokenText(text.slice(0, idx));

        const shape = mouthFor(ch);
        mouth = () => shape;

        const isWordChar = /[a-z0-9\p{L}]/iu.test(ch);
        if (isWordChar) {
          letterStreak += 1;
          // Play one soft bubbly chirp per word (and a second on long words) for a cute, unhurried rhythm
          if (letterStreak === 1 || letterStreak === 6) {
            const rising = text.endsWith('?') && idx > text.length - 10;
            playSpiritSyllable(ch, mood, rising);
          }
        } else {
          letterStreak = 0;
        }

        if (idx >= text.length) {
          timerRef.current = setTimeout(() => {
            if (activeIdRef.current !== runId) return;
            mouth = () => null;
            setSpeaking(false);
            setStatus('');
          }, 140);
          return;
        }

        // Natural cadence pauses at punctuation
        let delay = 25;
        if (ch === ',' || ch === ';' || ch === '·') delay = 95;
        else if (ch === '.' || ch === '!' || ch === '?') delay = 145;
        else if (ch === ' ') delay = 18;

        timerRef.current = setTimeout(step, delay);
      };

      timerRef.current = setTimeout(step, 35);
    },
    [stopSpeaking]
  );

  return { play, stopSpeaking, isSpeaking, voiceStatus, spokenText, dialogueKey };
}
