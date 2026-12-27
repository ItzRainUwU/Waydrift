'use client';

import { currentMouth } from '@/hooks/useNarration';
import { useEffect, useRef, useState } from 'react';
import type { SpiritMood } from '@/types/waydrift';

const poses: Record<SpiritMood, string> = {
  idle: 'Idle',
  happy: 'Success',
  rain: 'Rain',
  thinking: 'Thinking',
  sunset: 'Sunset',
};

export function Spirit({ mood, speaking }: { mood: SpiritMood; speaking: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let disposed = false;
    let cleanup = () => {};

    async function mount() {
      const [T, { createSpirit }, { createRig }] = await Promise.all([
        import('three'),
        import('../../assets/companion/model.mjs'),
        import('../../assets/companion/rig.mjs'),
      ]);
      if (disposed || !el) return;
      const gl = el.getContext('webgl2', { alpha: true, antialias: true });
      if (!gl) return;

      const renderer = new T.WebGLRenderer({ canvas: el, context: gl, alpha: true, antialias: true });
      renderer.setSize(480, 480, false);

      const camera = new T.OrthographicCamera(-1.62, 1.62, 1.62, -1.62, 0.1, 18);
      camera.position.set(0, 0.32, 7);
      camera.lookAt(0, -0.04, 0);

      const stage = new T.Scene();
      const actor = createSpirit();
      const rig = createRig(actor) as {
        pose: (
          time: number,
          mode: string,
          x: number,
          y: number,
          shape: string | null,
          smoothing: number,
          faceTime: number
        ) => void;
      };

      stage.add(actor, new T.HemisphereLight(0xfff7f3, 0xffe6ea, 1.9));
      for (const [color, intensity, x, y, z] of [
        [0xfff7ea, 1.66, 3, 3, 4],
        [0xfff2fd, 2.9, -3, 4, -2],
        [0xffc3b7, 0.75, 1, -2, 1],
      ]) {
        const light = new T.DirectionalLight(color, intensity);
        light.position.set(x, y, z);
        stage.add(light);
      }

      const reduce = matchMedia('(prefers-reduced-motion: reduce)');
      let x = 0;
      let y = 0;
      let last = -100;
      let firstFrame = true;
      let inView = false;
      const observer = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; });
      observer.observe(el);

      function track(e: PointerEvent) {
        if (!inView || e.pointerType === 'touch') return;
        const rect = el!.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;
        const cx = rect.left + rect.width * 0.5;
        const cy = rect.top + rect.height * 0.45;
        // Normalize pointer offset relative to the Spirit's actual screen position
        const spanX = Math.max(260, innerWidth * 0.45);
        const spanY = Math.max(220, innerHeight * 0.45);
        x = Math.max(-1, Math.min(1, (e.clientX - cx) / spanX));
        y = Math.max(-1, Math.min(1, (cy - e.clientY) / spanY));
      }
      function resetLook() {
        x = 0;
        y = 0;
      }
      window.addEventListener('pointermove', track, { passive: true });
      document.documentElement.addEventListener('pointerleave', resetLook);
      window.addEventListener('blur', resetLook);

      renderer.setAnimationLoop((ms) => {
        if (!inView || document.hidden || ms - last < 16) return;
        last = ms;

        const state = el.dataset.pose || 'Idle';
        const isTalking = state === 'Speaking';
        const faceTime = ms / 1000;
        const timeSec = reduce.matches ? 0 : faceTime;
        const shape = isTalking ? currentMouth() : null;
        actor.scale.setScalar(!reduce.matches && state === 'Idle' ? 1 + .012 * Math.sin(timeSec * 2.32) : 1);

        rig.pose(timeSec, state, x, y, shape, isTalking ? 0.36 : 0.24, faceTime);
        renderer.render(stage, camera);

        if (firstFrame) {
          firstFrame = false;
          setReady(true);
        }
      });

      cleanup = () => {
        observer.disconnect();
        renderer.setAnimationLoop(null);
        window.removeEventListener('pointermove', track);
        document.documentElement.removeEventListener('pointerleave', resetLook);
        window.removeEventListener('blur', resetLook);
        stage.traverse((obj) => {
          if (obj instanceof T.Mesh) {
            obj.geometry.dispose();
            [obj.material].flat().forEach((m) => m.dispose());
          }
        });
        renderer.dispose();
      };
    }

    mount().catch(() => setReady(false));
    return () => {
      disposed = true;
      cleanup();
    };
  }, []);

  return (
    <div className="mascot" aria-hidden>
      <canvas
        className={(ready ? 'ready' : '') + (speaking ? ' bouncing' : '')}
        ref={canvas}
        data-pose={speaking ? 'Speaking' : poses[mood]}
      />
    </div>
  );
}
