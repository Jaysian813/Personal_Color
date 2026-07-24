import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeImage } from '../api.js';

test('posts the image and language to the same-origin endpoint without a browser API key', async () => {
  let requestUrl;
  let requestInit;
  const controller = new AbortController();
  const fetchImpl = async (url, init) => {
    requestUrl = url;
    requestInit = init;
    return {
      ok: true,
      json: async () => ({ type: 'Light Summer', season: 'Summer' }),
    };
  };

  const response = await analyzeImage('jpeg-base64', 'en', {
    fetchImpl,
    signal: controller.signal,
  });

  assert.equal(response.type, 'Light Summer');
  assert.equal(requestUrl, '/api/analyze');
  assert.deepEqual(requestInit, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image: 'jpeg-base64', language: 'en' }),
    signal: controller.signal,
  });
  assert.equal(JSON.stringify(requestInit).includes('api-key'), false);
});

test('uses English by default', async () => {
  let requestBody;
  await analyzeImage('jpeg-base64', undefined, {
    fetchImpl: async (_url, init) => {
      requestBody = JSON.parse(init.body);
      return { ok: true, json: async () => ({ type: 'Light Summer' }) };
    },
  });

  assert.deepEqual(requestBody, { image: 'jpeg-base64', language: 'en' });
});

test('returns a controlled browser error when the endpoint fails', async () => {
  await assert.rejects(
    analyzeImage('jpeg-base64', 'en', {
      fetchImpl: async () => ({
        ok: false,
        json: async () => ({ error: 'Too many requests. Please try again later.' }),
      }),
    }),
    /Too many requests/i,
  );

  await assert.rejects(
    analyzeImage('jpeg-base64', 'en', {
      fetchImpl: async () => ({
        ok: false,
        json: async () => {
          throw new SyntaxError('invalid JSON');
        },
      }),
    }),
    /Analysis failed/i,
  );
});
