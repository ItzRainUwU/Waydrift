import * as T from 'three';
export const modes = ['Idle', 'Speaking', 'Thinking', 'Rain', 'Sunset', 'Success'];
const { sin, cos, PI } = Math, tau = 2 * PI;
export const cycle = 5.4;
const { clamp, lerp } = T.MathUtils;
const nodes = ['Float', 'Head', 'Orbit', 'Spin', 'Chime', 'EyeL', 'EyeR', 'BrowL', 'BrowR', 'Mouth', 'Tongue'];

export function createRig(model) {
  const n = Object.fromEntries(nodes.map((k) => [k, model.getObjectByName(k)]));
  let last = null;

  // All channels are absolute, so clips can also be sampled in any order.
  function pose(t, mode = 'Idle', x = 0, y = 0, viseme = null, smoothing = 1, faceTime = t) {
    const speaking = mode === 'Speaking',
      focus = mode === 'Thinking',
      rain = mode === 'Rain',
      bright = mode === 'Sunset',
      yay = mode === 'Success';

    const a = (t * tau) / cycle;
    const bob = sin(2 * a);
    const wave = sin(a);
    const hop = yay ? 0.24 * Math.max(0, sin(a * 4)) ** 2.4 : 0;
    const speakBounce = speaking ? 0.065 * Math.abs(sin(11 * a)) : 0;
    const pulse = speaking ? 0.5 + 0.5 * sin(16 * a) : 0;
    const tilt = focus ? -0.22 : rain ? 0.14 : bright ? 0.2 : 0.09;

    // Whole-body cursor drift, lively floating bob, joyful hops & talking cadence bounce
    n.Float.position.set(
      x * 0.15 + 0.03 * wave,
      bob * 0.105 +
        y * 0.09 +
        hop +
        speakBounce +
        (rain ? -0.08 : 0) +
        (bright ? 0.085 : 0),
      0
    );
    n.Float.rotation.set(
      -y * 0.16,
      x * 0.3,
      -x * 0.13 + (yay ? 0.08 * sin(a * 4) : 0),
      'YXZ'
    );

    // Expressive head follow + natural sway + talking nods layered on top of whole-body turn
    n.Head.rotation.set(
      -0.02 - y * 0.2 + 0.045 * cos(2 * a) + (rain ? 0.14 : focus ? -0.13 : bright ? -0.14 : 0) + 0.07 * pulse,
      0.03 + x * 0.32 + 0.07 * wave + (focus ? -0.2 : 0),
      tilt + 0.055 * sin(a * 2) + (yay ? 0.15 * sin(a * 4) : 0) + (speaking ? 0.05 * sin(8 * a) : 0),
      'YXZ'
    );

    // Orbiting golden halo ring banks smoothly with body movement
    n.Orbit.rotation.set(
      0.19 + 0.07 * sin(a * 2) + y * 0.14 + (focus ? 0.18 : 0),
      0.14 * wave - x * 0.12,
      -0.24 + 0.09 * wave + x * 0.18 + (rain ? -0.12 : bright ? 0.36 : 0),
      'ZXY'
    );
    n.Spin.rotation.y = a * (focus ? 3.5 : speaking ? 2.2 : 1.35);

    // Three coral chime rays pop out while talking, celebrating, or at sunset
    n.Chime.scale.setScalar(
      speaking
        ? 0.88 + 0.26 * pulse
        : yay
          ? 1.05 + 0.14 * sin(a * 4)
          : bright
            ? 0.86 + 0.08 * sin(a * 2)
            : 0.0001
    );

    // Keep blinking and syllables live even when the body is at rest.
    const time = ((faceTime % cycle) + cycle) % cycle;
    const blink = Math.max(
      ...[1.25, 3.65, 3.92].map((c) => Math.exp(-(((time - c) / 0.068) ** 2)))
    );

    for (const [side, s] of [
      ['L', -1],
      ['R', 1],
    ]) {
      const e = n['Eye' + side],
        b = n['Brow' + side];
      const px = s * 0.335 + 0.115 * x + 0.012 * wave + (focus ? -0.05 : 0);
      const py = 0.254 + 0.088 * y + (focus ? 0.04 : rain ? -0.046 : bright ? 0.052 : 0);
      e.position.set(px, py, 0.841 - 0.403 * px * px - 0.412 * (py - 0.21) ** 2);
      e.rotation.set(-0.824 * (py - 0.21), 0.806 * px, 0);
      e.scale.y = rain ? 0.82 : yay ? 0.86 : 1;

      const by =
        0.51 +
        0.045 * Math.max(-0.4, y) +
        0.015 * bob +
        (focus ? 0.028 + 0.024 * s : rain ? 0.018 : yay ? 0.052 : 0) +
        0.048 * pulse;
      b.position.set(s * 0.346, by, 0.85 - 0.403 * 0.346 ** 2 - 0.412 * (by - 0.21) ** 2);
      b.rotation.set(-0.824 * (by - 0.21), 0.28 * s, s * (rain ? -0.45 : focus ? 0.16 : 0));
    }

    const mouth = n.Mouth,
      weights = mouth.morphTargetInfluences;
    weights.fill(0);
    if (speaking) {
      const sequence = ['Ah', 'Oh', 'Ee', 'Closed', 'Oo', 'Ah', 'Grin', 'Ee', 'Oh', 'Closed', 'Ah', 'Ee'];
      const f = time * 8.5,
        k = Math.floor(f);
      for (let i = 0; i < 2; i++) {
        const key = viseme || sequence[(k + i) % sequence.length];
        const idx = mouth.morphTargetDictionary[key];
        if (idx !== undefined) weights[idx] += (i ? f - k : 1 - (f - k)) * 1.1;
      }
    } else if (rain) {
      weights[5] = 0.97;
    } else if (focus) {
      weights[3] = 0.85;
    } else if (yay) {
      weights[6] = 0.96;
    } else if (bright) {
      weights[0] = 0.86;
    } else {
      // Gentle living idle smile breath
      weights[0] = 0.46 + 0.14 * (0.5 + 0.5 * bob);
    }
    n.Tongue.morphTargetInfluences.splice(0, weights.length, ...weights);

    // Damping keeps interrupted poses and rapidly changing visemes continuous.
    if (smoothing < 1) {
      if (!last) last = Object.values(n).map((o) => o.clone(false));
      Object.values(n).forEach((o, i) => {
        const prev = last[i],
          k = clamp(smoothing, 0, 1);
        o.position.copy(prev.position.lerp(o.position, k));
        o.scale.copy(prev.scale.lerp(o.scale, k));
        o.quaternion.copy(prev.quaternion.slerp(o.quaternion, k));
        o.morphTargetInfluences?.forEach((v, j, arr) => {
          arr[j] = prev.morphTargetInfluences[j] = lerp(
            prev.morphTargetInfluences[j],
            v,
            Math.min(1, k * 2.1)
          );
        });
      });
    }
    // Damping the eyelids with the head would smooth a short blink away.
    n.EyeL.scale.y *= 1 - blink * 0.94;
    n.EyeR.scale.y *= 1 - blink * 0.94;
  }
  return { pose, n };
}

export function makeClips(model) {
  const { pose, n } = createRig(model);
  return modes.map((mode) => {
    const times = [],
      tracks = [];
    for (const o of Object.values(n)) {
      for (const prop of o.isMesh ? ['morphTargetInfluences'] : ['position', 'quaternion', 'scale']) {
        tracks.push({ o, prop, values: [] });
      }
    }
    for (let i = 0; i <= cycle * 30; i++) {
      const t = i / 30;
      times.push(t);
      pose(t, mode);
      for (const { o, prop, values } of tracks) values.push(...(o[prop].toArray?.() ?? o[prop]));
    }
    return new T.AnimationClip(
      mode,
      cycle,
      tracks.map(({ o, prop, values }) => {
        const Track =
          prop === 'quaternion'
            ? T.QuaternionKeyframeTrack
            : prop === 'morphTargetInfluences'
              ? T.NumberKeyframeTrack
              : T.VectorKeyframeTrack;
        return new Track(o.name + '.' + prop, times, values).optimize();
      })
    );
  });
}
