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

function setPixel(image, x, y, r, g, b) {
  const index = (y * image.width + x) * 4;
  image.data[index] = r;
  image.data[index + 1] = g;
  image.data[index + 2] = b;
}

test('accepts a bright neutral and uniform paper sample', () => {
  const stats = samplePaper(solidImage(210, 208, 206), { x: 0, y: 0, width: 1, height: 1 });
  assert.deepEqual(evaluatePaper(stats), { valid: true, reason: null });
});

test('rejects dark, clipped, colored, and non-uniform samples', () => {
  assert.equal(evaluatePaper(samplePaper(solidImage(90, 90, 90), { x: 0, y: 0, width: 1, height: 1 })).reason, 'paper-too-dark');
  assert.equal(evaluatePaper(samplePaper(solidImage(255, 255, 255), { x: 0, y: 0, width: 1, height: 1 })).reason, 'paper-overexposed');
  assert.equal(evaluatePaper(samplePaper(solidImage(230, 180, 160), { x: 0, y: 0, width: 1, height: 1 })).reason, 'paper-not-neutral');

  const nonUniform = solidImage(100, 100, 100);
  for (let y = 0; y < nonUniform.height; y += 1) {
    for (let x = 5; x < nonUniform.width; x += 1) {
      setPixel(nonUniform, x, y, 210, 210, 210);
    }
  }
  assert.equal(
    evaluatePaper(samplePaper(nonUniform, { x: 0, y: 0, width: 1, height: 1 }, 0)).reason,
    'paper-not-uniform',
  );
});

test('samples exactly the central 80 percent of the paper guide by default', () => {
  const image = solidImage(20, 40, 60);
  for (let y = 1; y < 9; y += 1) {
    for (let x = 1; x < 9; x += 1) {
      setPixel(image, x, y, 200, 190, 180);
    }
  }

  const stats = samplePaper(image, { x: 0, y: 0, width: 1, height: 1 });

  assert.equal(stats.meanR, 200);
  assert.equal(stats.meanG, 190);
  assert.equal(stats.meanB, 180);
});

test('accepts exact paper thresholds and rejects the first values beyond them', () => {
  const base = {
    meanR: 180,
    meanG: 180,
    meanB: 180,
    meanLuminance: 145,
    clippedRatio: 0.08,
    luminanceStdDev: 42,
  };

  assert.deepEqual(evaluatePaper(base), { valid: true, reason: null });
  assert.equal(evaluatePaper({ ...base, meanLuminance: 144.999 }).reason, 'paper-too-dark');
  assert.equal(evaluatePaper({ ...base, clippedRatio: 0.080001 }).reason, 'paper-overexposed');
  assert.deepEqual(
    evaluatePaper({ ...base, meanR: 180, meanG: 145, meanB: 145 }),
    { valid: true, reason: null },
  );
  assert.equal(
    evaluatePaper({ ...base, meanR: 180.001, meanG: 145, meanB: 145 }).reason,
    'paper-not-neutral',
  );
  assert.equal(
    evaluatePaper({ ...base, luminanceStdDev: 42.001 }).reason,
    'paper-not-uniform',
  );
});

test('computes bounded gains that move a warm cast toward neutral', () => {
  const gains = calculateWhiteBalanceGains({ meanR: 225, meanG: 200, meanB: 175 });
  assert.ok(gains.r < 1);
  assert.ok(gains.b > 1);
  assert.ok(Object.values(gains).every(value => value >= 0.72 && value <= 1.28));
});

test('preserves exact gain boundaries and clamps values beyond them', () => {
  assert.equal(calculateWhiteBalanceGains({ meanR: 150, meanG: 87, meanB: 87 }).r, 0.72);
  assert.equal(calculateWhiteBalanceGains({ meanR: 151, meanG: 87, meanB: 87 }).r, 0.72);
  assert.equal(calculateWhiteBalanceGains({ meanR: 71, meanG: 71, meanB: 50 }).b, 1.28);
  assert.equal(calculateWhiteBalanceGains({ meanR: 72, meanG: 72, meanB: 49 }).b, 1.28);
});

test('applies gains without mutating the source', () => {
  const source = solidImage(200, 180, 160, 1, 1);
  const corrected = applyWhiteBalance(source, { r: 0.9, g: 1, b: 1.125 });
  assert.deepEqual([...source.data.slice(0, 4)], [200, 180, 160, 255]);
  assert.deepEqual([...corrected.data.slice(0, 4)], [180, 180, 180, 255]);
});
