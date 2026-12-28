import test from 'node:test';
import assert from 'node:assert/strict';
import { VisualizerEngine } from '../src/utils/audioVisualizer.ts';

test('native playback stays routed normally until the audio context runs', async () => {
  let sourceCount = 0;
  let resumeContext!: () => void;
  const node = () => ({ connect() {}, disconnect() {} });
  class MockContext {
    state = 'suspended';
    destination = {};
    currentTime = 0;
    resume() {
      return new Promise<void>(resolve => {
        resumeContext = () => { this.state = 'running'; resolve(); };
      });
    }
    createGain() { return { ...node(), gain: { value: 1 } }; }
    createAnalyser() { return { ...node(), fftSize: 0, smoothingTimeConstant: 0 }; }
    createMediaElementSource() { sourceCount++; return node(); }
    async close() { this.state = 'closed'; }
  }
  const globals = globalThis as any;
  const saved = new Map(['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame'].map(k => [k, globals[k]]));
  globals.window = { AudioContext: MockContext, addEventListener() {}, removeEventListener() {} };
  globals.document = { createElement: () => ({ volume: 1 }) };
  globals.requestAnimationFrame = () => 1;
  globals.cancelAnimationFrame = () => {};
  const engine = new VisualizerEngine();
  try {
    engine.init({ paused: true, ended: false, addEventListener() {}, removeEventListener() {} } as any,
      { getContext: () => null } as any);
    const unlocking = engine.unlockContext();
    assert.equal(sourceCount, 0);
    resumeContext();
    await unlocking;
    assert.equal(sourceCount, 1);
    await engine.unlockContext();
    assert.equal(sourceCount, 1);
  } finally {
    engine.stop();
    for (const [key, value] of saved) {
      if (value === undefined) delete globals[key]; else globals[key] = value;
    }
  }
});

test('embedded and native fallback sources never attach a Web Audio graph', async () => {
  const globals = globalThis as any;
  const saved = new Map(['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame'].map(k => [k, globals[k]]));
  let contexts = 0;
  globals.window = { AudioContext: class { constructor() { contexts++; } }, addEventListener() {}, removeEventListener() {} };
  globals.document = { createElement: () => ({ volume: 1 }) };
  globals.requestAnimationFrame = () => 1;
  globals.cancelAnimationFrame = () => {};
  const engine = new VisualizerEngine();
  try {
    const audio = { paused: true, ended: false, addEventListener() {}, removeEventListener() {} } as any;
    const canvas = { getContext: () => null } as any;
    engine.init(audio, canvas);
    engine.setExternalSource(true);
    await engine.unlockContext();
    assert.equal(contexts, 0);
    engine.stop();
    engine.setExternalSource(false);
    engine.init(audio, canvas, false);
    await engine.unlockContext();
    assert.equal(contexts, 0);
  } finally {
    engine.stop();
    for (const [key, value] of saved) {
      if (value === undefined) delete globals[key]; else globals[key] = value;
    }
  }
});
