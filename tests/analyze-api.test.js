import test from 'node:test';
import assert from 'node:assert/strict';
import handler, { createAnalyzeHandler } from '../api/analyze.js';
import { requestAnthropicAnalysis } from '../server/anthropic-client.js';
import { TINY_JPEG_BASE64 } from './fixtures/tiny-jpeg.js';

const jpeg = TINY_JPEG_BASE64;
const validBody = Object.freeze({ image: jpeg, language: 'en' });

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

function mockHttp({ method = 'POST', body = validBody, headers = {} } = {}) {
  const normalizedHeaders = Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]),
  );
  const req = { method, body, headers: normalizedHeaders };
  const responseHeaders = {};
  const res = {
    statusCode: 200,
    body: undefined,
    setHeader(name, value) {
      responseHeaders[name.toLowerCase()] = value;
    },
    getHeader(name) {
      return responseHeaders[name.toLowerCase()];
    },
    end(payload = '') {
      this.body = payload ? JSON.parse(payload) : undefined;
    },
  };
  return { req, res };
}

test('default export is a Vercel request handler', () => {
  assert.equal(typeof handler, 'function');
});

test('rejects non-POST without calling Anthropic', async () => {
  const endpoint = createAnalyzeHandler({
    limiter: { consume: () => ({ allowed: true, remaining: 4, retryAfterMs: 0 }) },
    analyze: async () => {
      throw new Error('must not be called');
    },
  });
  const { req, res } = mockHttp({ method: 'GET' });

  await endpoint(req, res);

  assert.equal(res.statusCode, 405);
  assert.equal(res.getHeader('allow'), 'POST');
  assert.deepEqual(res.body, { error: 'Method not allowed.' });
});

test('returns 429 with retry guidance when the client exceeds its budget', async () => {
  const endpoint = createAnalyzeHandler({
    limiter: { consume: () => ({ allowed: false, remaining: 0, retryAfterMs: 1_001 }) },
    analyze: async () => completeResult(),
  });
  const { req, res } = mockHttp({
    method: 'POST',
    body: validBody,
    headers: { 'x-forwarded-for': '203.0.113.1' },
  });

  await endpoint(req, res);

  assert.equal(res.statusCode, 429);
  assert.equal(res.getHeader('retry-after'), '2');
  assert.deepEqual(res.body, { error: 'Too many requests. Please try again later.' });
});

test('rate limits by the first forwarded IP with real-IP and unknown fallbacks', async () => {
  const observedKeys = [];
  const endpoint = createAnalyzeHandler({
    limiter: {
      consume(key) {
        observedKeys.push(key);
        return { allowed: false, remaining: 0, retryAfterMs: 1_000 };
      },
    },
    analyze: async () => completeResult(),
  });

  for (const headers of [
    { 'x-forwarded-for': ' 203.0.113.1, 198.51.100.2 ', 'x-real-ip': '192.0.2.3' },
    { 'x-real-ip': '192.0.2.3' },
    {},
  ]) {
    const { req, res } = mockHttp({ headers });
    await endpoint(req, res);
    assert.equal(res.statusCode, 429);
  }

  assert.deepEqual(observedKeys, ['203.0.113.1', '192.0.2.3', 'unknown']);
});

test('validates the request before calling the analysis service', async () => {
  const endpoint = createAnalyzeHandler({
    limiter: { consume: () => ({ allowed: true, remaining: 4, retryAfterMs: 0 }) },
    analyze: async () => {
      throw new Error('must not be called');
    },
  });
  const { req, res } = mockHttp({ body: { image: 'not-base64', language: 'en' } });

  await endpoint(req, res);

  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /image/i);
});

test('passes a validated request and the server API key to the analysis service', async () => {
  const originalKey = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'server-only-secret';
  let received;
  const endpoint = createAnalyzeHandler({
    limiter: { consume: () => ({ allowed: true, remaining: 4, retryAfterMs: 0 }) },
    analyze: async (request) => {
      received = request;
      return completeResult();
    },
  });
  const { req, res } = mockHttp({
    body: validBody,
    headers: { 'x-forwarded-for': '203.0.113.1, 198.51.100.2' },
  });

  try {
    await endpoint(req, res);
  } finally {
    if (originalKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = originalKey;
  }

  assert.equal(res.statusCode, 200);
  assert.equal(res.getHeader('content-type'), 'application/json; charset=utf-8');
  assert.deepEqual(res.body, completeResult());
  assert.deepEqual(received, { ...validBody, apiKey: 'server-only-secret' });
  assert.equal(JSON.stringify(res.body).includes('server-only-secret'), false);
});

test('returns 500 when the server API key is not configured', async () => {
  const originalKey = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  const endpoint = createAnalyzeHandler({
    limiter: { consume: () => ({ allowed: true, remaining: 4, retryAfterMs: 0 }) },
    analyze: async () => completeResult(),
  });
  const { req, res } = mockHttp();

  try {
    await endpoint(req, res);
  } finally {
    if (originalKey !== undefined) process.env.ANTHROPIC_API_KEY = originalKey;
  }

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: 'Analysis service is not configured.' });
});

test('maps internal analysis failures without exposing raw errors', async () => {
  const originalKey = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'server-only-secret';
  const cases = [
    ['UPSTREAM_TIMEOUT', 504, 'Analysis service timed out. Please try again.'],
    ['UPSTREAM_AUTH', 502, 'Analysis service is temporarily unavailable.'],
    ['UPSTREAM_RATE_LIMIT', 502, 'Analysis service is temporarily unavailable.'],
    ['UPSTREAM_NETWORK', 502, 'Analysis service is temporarily unavailable.'],
    ['UPSTREAM_INVALID_RESPONSE', 502, 'Analysis service returned an invalid response.'],
  ];

  try {
    for (const [code, status, message] of cases) {
      const endpoint = createAnalyzeHandler({
        limiter: { consume: () => ({ allowed: true, remaining: 4, retryAfterMs: 0 }) },
        analyze: async () => {
          throw Object.assign(new Error('raw upstream body and server-only-secret'), { code });
        },
      });
      const { req, res } = mockHttp();
      await endpoint(req, res);
      assert.equal(res.statusCode, status);
      assert.deepEqual(res.body, { error: message });
      assert.equal(JSON.stringify(res.body).includes('raw upstream'), false);
      assert.equal(JSON.stringify(res.body).includes('server-only-secret'), false);
    }
  } finally {
    if (originalKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = originalKey;
  }
});

test('sends a timed Anthropic image request and normalizes fenced JSON', async () => {
  let requestUrl;
  let requestInit;
  const expected = completeResult();
  const fetchImpl = async (url, init) => {
    requestUrl = url;
    requestInit = init;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        content: [{ type: 'text', text: `\n\`\`\`json\n${JSON.stringify({ ...expected, ignored: true })}\n\`\`\`\n` }],
      }),
    };
  };

  const result = await requestAnthropicAnalysis({
    ...validBody,
    apiKey: 'private-key',
    fetchImpl,
    timeoutMs: 50,
  });

  assert.equal(requestUrl, 'https://api.anthropic.com/v1/messages');
  assert.equal(requestInit.method, 'POST');
  assert.equal(requestInit.headers['x-api-key'], 'private-key');
  assert.equal(requestInit.headers['anthropic-version'], '2023-06-01');
  assert.equal(requestInit.signal instanceof AbortSignal, true);
  const outbound = JSON.parse(requestInit.body);
  assert.equal(outbound.model, 'claude-sonnet-4-6');
  assert.equal(outbound.messages[0].content[0].source.data, jpeg);
  assert.match(outbound.messages[0].content[1].text, /white-balanced.*white paper/i);
  assert.deepEqual(result, expected);
});

test('maps Anthropic HTTP, network, timeout, and invalid payload failures to internal codes', async () => {
  const request = { ...validBody, apiKey: 'private-key', timeoutMs: 5 };
  const cases = [
    [async () => ({ ok: false, status: 401 }), 'UPSTREAM_AUTH'],
    [async () => ({ ok: false, status: 429 }), 'UPSTREAM_RATE_LIMIT'],
    [async () => ({ ok: false, status: 500 }), 'UPSTREAM_HTTP'],
    [async () => { throw new TypeError('network detail'); }, 'UPSTREAM_NETWORK'],
    [async () => ({ ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: '{}' }] }) }), 'UPSTREAM_INVALID_RESPONSE'],
  ];

  for (const [fetchImpl, code] of cases) {
    await assert.rejects(
      requestAnthropicAnalysis({ ...request, fetchImpl }),
      error => error.code === code && !error.message.includes('network detail'),
    );
  }

  const abortingFetch = async (_url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
  });
  await assert.rejects(
    requestAnthropicAnalysis({ ...request, fetchImpl: abortingFetch, timeoutMs: 1 }),
    error => error.code === 'UPSTREAM_TIMEOUT',
  );
});
