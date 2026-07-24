import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAnalyzeRequest, normalizeAnalysisResult } from '../server/analysis-contract.js';
import { buildPrompt } from '../server/prompt.js';
import { TINY_JPEG_BASE64 } from './fixtures/tiny-jpeg.js';

const jpeg = TINY_JPEG_BASE64;

function mutateJpeg(mutator) {
  const image = Buffer.from(jpeg, 'base64');
  mutator(image);
  return image.toString('base64');
}

function firstSofOffset(image) {
  return image.indexOf(Buffer.from([0xff, 0xc0]));
}

function completeResult(overrides = {}) {
  return {
    type: 'Light Summer',
    korean_name: '라이트 서머',
    season: 'Summer',
    tone: 'Cool',
    value: 'Light',
    chroma: 'Soft',
    description: 'Soft, cool and light.',
    tags: ['soft', 'cool'],
    recommended_colors: [{ name: 'Powder Blue', hex: '#B9CCE5' }],
    avoid_colors: [{ name: 'Orange', hex: '#D95F36' }],
    makeup: { foundation: 'Cool beige', eye: 'Taupe', blush: 'Rose', lip: 'Soft berry' },
    hair_colors: [{ name: 'Ash Brown', hex: '#584B45' }],
    accessories: { metals: ['Silver'], guidance: 'Choose soft, cool shine.' },
    ...overrides,
  };
}

test('accepts a small JPEG request in a supported language', () => {
  assert.deepEqual(validateAnalyzeRequest({ image: jpeg, language: 'en' }), { image: jpeg, language: 'en' });
});

test('rejects invalid language, non-JPEG data, malformed base64, and oversized images', () => {
  assert.throws(() => validateAnalyzeRequest({ image: jpeg, language: 'fr' }), /language/i);
  assert.throws(() => validateAnalyzeRequest({ image: Buffer.from('text').toString('base64'), language: 'en' }), /JPEG/i);
  assert.throws(() => validateAnalyzeRequest({ image: '*not-base64*', language: 'en' }), /base64/i);
  assert.throws(() => validateAnalyzeRequest({ image: Buffer.alloc(1_500_001, 1).toString('base64'), language: 'en' }), /large/i);
});

test('rejects noncanonical base64 JPEG data', () => {
  assert.throws(() => validateAnalyzeRequest({ image: '/9gA/9l=', language: 'en' }), /base64/i);
});

test('rejects truncated and corrupt JPEG segment structures', () => {
  const truncated = Buffer.from(jpeg, 'base64').subarray(0, -12).toString('base64');
  const invalidLength = mutateJpeg(image => image.writeUInt16BE(1, 4));

  assert.throws(() => validateAnalyzeRequest({ image: truncated, language: 'en' }), /JPEG/i);
  assert.throws(() => validateAnalyzeRequest({ image: invalidLength, language: 'en' }), /JPEG/i);
});

test('rejects JPEGs without a frame header or scan', () => {
  const missingSof = mutateJpeg(image => {
    const offset = firstSofOffset(image);
    assert.ok(offset > 0);
    image[offset + 1] = 0xe1;
  });
  const missingSos = mutateJpeg(image => {
    for (let offset = image.indexOf(Buffer.from([0xff, 0xda]));
      offset >= 0;
      offset = image.indexOf(Buffer.from([0xff, 0xda]), offset + 2)) {
      image[offset + 1] = 0xe1;
    }
  });

  assert.throws(() => validateAnalyzeRequest({ image: missingSof, language: 'en' }), /JPEG/i);
  assert.throws(() => validateAnalyzeRequest({ image: missingSos, language: 'en' }), /JPEG/i);
});

test('rejects JPEG frame dimensions that are unreasonable', () => {
  const zeroWidth = mutateJpeg(image => {
    const offset = firstSofOffset(image);
    assert.ok(offset > 0);
    image.writeUInt16BE(0, offset + 7);
  });
  const unreasonable = mutateJpeg(image => {
    const offset = firstSofOffset(image);
    assert.ok(offset > 0);
    image.writeUInt16BE(0xffff, offset + 5);
    image.writeUInt16BE(0xffff, offset + 7);
  });

  assert.throws(() => validateAnalyzeRequest({ image: zeroWidth, language: 'en' }), /JPEG/i);
  assert.throws(() => validateAnalyzeRequest({ image: unreasonable, language: 'en' }), /JPEG/i);
});

test('rejects an oversized base64 payload before decoding it', () => {
  const oversized = `${'A'.repeat(2_000_000 - 4)}/9j/2Q==`;
  const originalFrom = Buffer.from;
  let decoded = false;
  Buffer.from = (...args) => {
    decoded = true;
    return originalFrom(...args);
  };

  try {
    assert.throws(() => validateAnalyzeRequest({ image: oversized, language: 'en' }), /large/i);
    assert.equal(decoded, false);
  } finally {
    Buffer.from = originalFrom;
  }
});

test('normalizes a complete supported subtype result without retaining unknown fields', () => {
  const result = normalizeAnalysisResult(completeResult({ untrusted: 'discard me' }));
  assert.equal(result.type, 'Light Summer');
  assert.deepEqual(result, completeResult());
  assert.equal('untrusted' in result, false);
});

test('rejects incomplete, unsupported, and unsafe analysis results', () => {
  assert.throws(() => normalizeAnalysisResult(completeResult({ type: 'Unknown' })), /type/i);
  assert.throws(() => normalizeAnalysisResult(completeResult({ tone: 'Hot' })), /tone/i);
  assert.throws(() => normalizeAnalysisResult(completeResult({ recommended_colors: [] })), /recommended_colors/i);
  assert.throws(() => normalizeAnalysisResult(completeResult({ hair_colors: [{ name: 'Ash Brown', hex: 'brown' }] })), /hex/i);
  assert.throws(() => normalizeAnalysisResult(completeResult({ description: 'x'.repeat(1201) })), /description/i);
});

test('builds a JSON-only prompt with calibrated-image and language requirements', () => {
  const korean = buildPrompt('ko');
  const english = buildPrompt('en');

  for (const prompt of [korean, english]) {
    assert.match(prompt, /Light Spring/);
    assert.match(prompt, /Cool Winter/);
    assert.match(prompt, /white-balanced.*white paper/i);
    assert.match(prompt, /JSON only/i);
    assert.match(prompt, /type.*season.*tone.*value.*chroma.*English/i);
  }
  assert.match(korean, /Korean/i);
  assert.match(english, /English/i);
});
