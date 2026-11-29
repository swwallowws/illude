// Run with: npm test (node --test needs each file named)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WorldEngine } from '../src/world.js';

function drift(world, frames, deltaTime) {
  for (let i = 0; i < frames; i++) {
    world.update(deltaTime, { rms: 1, centroid: 0.5, flux: 0 }, 2);
  }
}

test('coming back to a hidden tab does not throw the camera across the world', () => {
  const world = new WorldEngine();
  drift(world, 120, 1 / 60); // two seconds of drifting at full speed
  const before = { ...world.position };
  const perFrame = Math.hypot(world.velocity.x, world.velocity.y) * 60 / 60;

  drift(world, 1, 30); // the browser paused the tab for 30 seconds

  const moved = Math.hypot(world.position.x - before.x, world.position.y - before.y);
  assert.ok(moved < perFrame * 10, `the camera jumped ${moved}, one frame moves about ${perFrame}`);
});
