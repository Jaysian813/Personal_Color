import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('camera markup contains guides and no upload or API-key controls', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="cameraVideo"/);
  assert.match(html, /id="faceGuide"/);
  assert.match(html, /id="paperGuide"/);
  assert.match(html, /id="cameraStatus"/);
  assert.match(html, /id="captureCountdown"/);
  assert.doesNotMatch(html, /id="fileInput"|id="uploadPanel"|id="apiKeyInput"/);
});
