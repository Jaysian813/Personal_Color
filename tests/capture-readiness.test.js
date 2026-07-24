import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFace, initialCaptureState, nextCaptureState } from '../capture-readiness.js';

const guide = { x: 0.2, y: 0.08, width: 0.5, height: 0.78 };
const validFace = { x: 0.3, y: 0.2, width: 0.3, height: 0.45, confidence: 0.9 };

test('prioritizes face failures before paper failures', () => {
  assert.equal(evaluateFace([], guide).reason, 'face-missing');
  assert.equal(evaluateFace([validFace, validFace], guide).reason, 'multiple-faces');
});

test('rejects low confidence, badly sized, and off-guide faces', () => {
  assert.equal(evaluateFace([{ ...validFace, confidence: 0.64 }], guide).reason, 'face-low-confidence');
  assert.equal(evaluateFace([{ ...validFace, width: 0.21 }], guide).reason, 'face-too-small');
  assert.equal(evaluateFace([{ ...validFace, width: 0.56 }], guide).reason, 'face-too-large');
  assert.equal(evaluateFace([{ ...validFace, x: 0.71 }], guide).reason, 'face-outside-guide');
  const result = evaluateFace([validFace], guide);
  assert.equal(result.valid, true);
  assert.equal(result.reason, null);
  assert.ok(Math.abs(result.center.x - 0.45) < Number.EPSILON);
  assert.ok(Math.abs(result.center.y - 0.425) < Number.EPSILON);
});

test('requires continuous readiness and cancels countdown when readiness is lost', () => {
  let state = initialCaptureState();
  state = nextCaptureState(state, { ready: true }, 0);
  state = nextCaptureState(state, { ready: true }, 1000);
  assert.equal(state.phase, 'countdown');
  state = nextCaptureState(state, { ready: false }, 1200);
  assert.deepEqual(state, initialCaptureState());
});

test('emits capture exactly once after the countdown', () => {
  let state = initialCaptureState();
  state = nextCaptureState(state, { ready: true }, 0);
  state = nextCaptureState(state, { ready: true }, 1000);
  state = nextCaptureState(state, { ready: true }, 1750);
  assert.equal(state.phase, 'capture');
  assert.equal(nextCaptureState(state, { ready: true }, 1800).phase, 'captured');
});
