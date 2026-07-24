import test from 'node:test';
import assert from 'node:assert/strict';
import {
  samplePaper,
  evaluatePaper,
  calculateWhiteBalanceGains,
  applyWhiteBalance,
} from '../camera-calibration.js';

function solidImage(r, g, b, width = 10, height = 10) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
  }
  return { data, width, height };
}

test('accepts a bright neutral and uniform paper sample', () => {
  const stats = samplePaper(solidImage(210, 208, 206), { x: 0, y: 0, width: 1, height: 1 });
  assert.deepEqual(evaluatePaper(stats), { valid: true, reason: null });
});

test('rejects dark, clipped, colored, and non-uniform samples', () => {
  assert.equal(evaluatePaper(samplePaper(solidImage(90, 90, 90), { x: 0, y: 0, width: 1, height: 1 })).reason, 'paper-too-dark');
  assert.equal(evaluatePaper(samplePaper(solidImage(255, 255, 255), { x: 0, y: 0, width: 1, height: 1 })).reason, 'paper-overexposed');
  assert.equal(evaluatePaper(samplePaper(solidImage(230, 180, 160), { x: 0, y: 0, width: 1, height: 1 })).reason, 'paper-not-neutral');
});

test('computes bounded gains that move a warm cast toward neutral', () => {
  const gains = calculateWhiteBalanceGains({ meanR: 225, meanG: 200, meanB: 175 });
  assert.ok(gains.r < 1);
  assert.ok(gains.b > 1);
  assert.ok(Object.values(gains).every(value => value >= 0.72 && value <= 1.28));
});

test('applies gains without mutating the source', () => {
  const source = solidImage(200, 180, 160, 1, 1);
  const corrected = applyWhiteBalance(source, { r: 0.9, g: 1, b: 1.125 });
  assert.deepEqual([...source.data.slice(0, 4)], [200, 180, 160, 255]);
  assert.deepEqual([...corrected.data.slice(0, 4)], [180, 180, 180, 255]);
});
