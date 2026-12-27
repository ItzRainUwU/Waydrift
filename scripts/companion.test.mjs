import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSpirit } from '../assets/companion/model.mjs';
import { createRig, modes } from '../assets/companion/rig.mjs';

for (const mode of modes) {
  test(`${mode} follows and blinks while idle motion is paused`, () => {
    const { pose, n } = createRig(createSpirit());
    const look = (x, seconds) => pose(0, mode, x, 0, null, 0.24, seconds);
    look(-1, 1);
    const left = n.Head.rotation.y;
    const gaze = n.EyeL.position.x;
    const open = n.EyeL.scale.y;

    look(-1, 1.25);
    for (const eye of [n.EyeL, n.EyeR]) assert.ok(eye.scale.y < open * 0.1);

    for (let frame = 1; frame <= 24; frame++) look(1, 1.25 + frame / 60);
    for (const eye of [n.EyeL, n.EyeR]) assert.ok(eye.scale.y > open * 0.99);
    assert.ok(n.Head.rotation.y > left + 0.5);
    assert.ok(n.EyeL.position.x > gaze + 0.18);
  });
}
