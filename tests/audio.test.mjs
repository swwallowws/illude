// Run with: npm test (node --test needs each file named)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AudioPipeline } from '../src/audio.js';

test('a refused microphone closes the audio context it opened', async () => {
  let opened = 0;
  let closed = 0;
  globalThis.window = {
    AudioContext: class {
      constructor() { opened++; }
      close() { closed++; return Promise.resolve(); }
    },
  };
  Object.defineProperty(globalThis.navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: () => Promise.reject(new Error('Permission denied')) },
  });
  const realError = console.error;
  console.error = () => {};
  try {
    const audio = new AudioPipeline();
    assert.equal(await audio.start(), false);
    assert.equal(await audio.start(), false);
    assert.equal(opened, 2);
    assert.equal(closed, 2, 'every context opened for a refused microphone is closed');
    assert.equal(audio.isRunning, false);
  } finally {
    console.error = realError;
    delete globalThis.window;
    delete globalThis.navigator.mediaDevices;
  }
});

test('stopping clears the features so nothing stale is shown', () => {
  const audio = new AudioPipeline();
  audio.features = { rms: 0.8, bass: 0.5, mid: 0.4, high: 0.3, centroid: 0.6, flux: 0.2 };
  audio.isRunning = true;
  audio.stop();
  for (const [name, value] of Object.entries(audio.features)) {
    assert.equal(value, 0, `${name} kept ${value}`);
  }
});
