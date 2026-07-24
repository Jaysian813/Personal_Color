# Live Camera Calibrated Analysis Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace uploads and manual snapshots with automatic, paper-calibrated live capture; move Anthropic access behind Vercel; and render a portrait-led report with a stable theme for each of the 16 personal-color subtypes.

**Architecture:** Keep face detection behind a MediaPipe adapter and keep paper calibration/readiness in pure browser-independent modules. The browser sends one corrected JPEG to a Vercel function, which validates the request, calls Anthropic with a server-only key, validates the response, and returns normalized report data. Result content, theming, and export remain client-side.

**Tech Stack:** Plain HTML/CSS/ES modules, Canvas 2D, MediaPipe Tasks Vision `0.10.35` with BlazeFace short-range, Node.js 20 built-in test runner, Vercel Node Functions, Anthropic Messages API via `fetch`, html2canvas.

## Global Constraints

- Calibrated live-camera capture is the only image input; remove every upload path.
- Live video stays local. Send only one corrected JPEG after user approval.
- Require exactly one face and a valid white-paper sample before capture.
- Require about `1000 ms` of continuous readiness, then a cancellable `750 ms` countdown.
- Paper inset region: sample the central `80%` of the visible guide.
- Reject paper mean luminance below `145`, clipped-pixel ratio above `0.08`, RGB channel spread above `35`, or luminance standard deviation above `42`.
- Clamp white-balance channel gains to `[0.72, 1.28]`.
- Pin MediaPipe URLs to `0.10.35`; do not use `latest`.
- Keep `ANTHROPIC_API_KEY` server-only; never store or return it.
- Accept only base64 JPEG payloads whose decoded image is at most `1_500_000` bytes.
- Rate limit each client IP to `5` requests per `10` minutes for the initial release.
- Do not persist portraits or reports in browser storage, Vercel storage, or a database.
- Stable identifiers remain English; descriptive fields follow `en` or `ko`.
- Preserve existing user changes. Stage and commit only files named by the current task.
- Run all commands from `C:\Users\jaygm\Desktop\Coding\Projects\Personal_Color`.

## File Structure

- Create `package.json` — ESM mode and Node test scripts.
- Create `camera-calibration.js` — paper statistics and bounded white balance.
- Create `capture-readiness.js` — face/paper validation priority and automatic-capture state machine.
- Create `face-detector.js` — replaceable MediaPipe Face Detector adapter.
- Create `result-themes.js` — fixed tokens for all 16 subtypes.
- Create `server/analysis-contract.js` — request/result validation and normalization.
- Create `server/prompt.js` — Anthropic report prompt and language instruction.
- Create `server/rate-limit.js` — initial fixed-window IP limiter.
- Create `server/anthropic-client.js` — timed upstream request and JSON extraction.
- Create `api/analyze.js` — Vercel HTTP boundary.
- Create `.env.example` — secret variable name only.
- Create `tests/*.test.js` — Node unit/integration tests for each focused module.
- Modify `index.html` — camera-only guided capture and editorial report markup.
- Modify `app.js` — camera orchestration, automatic capture, report rendering, and cleanup.
- Modify `api.js` — browser request wrapper only.
- Modify `style.css` — camera guides, states, responsive 16-theme report, and export mode.
- Modify `.gitignore` — ignore `.env*` except `.env.example`.

---

### Task 1: Establish the Test Harness and Paper Calibration Module

**Files:**
- Create: `package.json`
- Create: `camera-calibration.js`
- Create: `tests/camera-calibration.test.js`

**Interfaces:**
- Consumes: `{ data: Uint8ClampedArray, width: number, height: number }` and normalized `{ x, y, width, height }`.
- Produces:
  - `samplePaper(image, normalizedRect, inset = 0.1): PaperStats`
  - `evaluatePaper(stats, thresholds?): { valid: boolean, reason: string | null }`
  - `calculateWhiteBalanceGains(stats, limits?): { r: number, g: number, b: number }`
  - `applyWhiteBalance(image, gains): PixelImage`

- [ ] **Step 1: Create the zero-dependency ESM test harness**

```json
{
  "name": "personal-color",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --test",
    "test:camera": "node --test tests/camera-calibration.test.js tests/capture-readiness.test.js tests/face-detector.test.js",
    "test:server": "node --test tests/analysis-contract.test.js tests/rate-limit.test.js tests/analyze-api.test.js",
    "test:report": "node --test tests/result-themes.test.js tests/client-api.test.js"
  },
  "engines": {
    "node": ">=20"
  }
}
```

- [ ] **Step 2: Write failing paper-quality and gain tests**

```js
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
```

- [ ] **Step 3: Run the tests and verify RED**

Run: `npm test -- --test-name-pattern="paper|gains"`

Expected: FAIL because `camera-calibration.js` does not exist.

- [ ] **Step 4: Implement the minimal calibration functions**

```js
export const PAPER_THRESHOLDS = Object.freeze({
  minLuminance: 145,
  maxClippedRatio: 0.08,
  maxChannelSpread: 35,
  maxLuminanceStdDev: 42,
});

export const GAIN_LIMITS = Object.freeze({ min: 0.72, max: 1.28 });

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const luminance = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export function samplePaper(image, rect, inset = 0.1) {
  const left = Math.floor((rect.x + rect.width * inset) * image.width);
  const top = Math.floor((rect.y + rect.height * inset) * image.height);
  const right = Math.ceil((rect.x + rect.width * (1 - inset)) * image.width);
  const bottom = Math.ceil((rect.y + rect.height * (1 - inset)) * image.height);
  let count = 0, sumR = 0, sumG = 0, sumB = 0, sumY = 0, sumY2 = 0, clipped = 0;
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const i = (y * image.width + x) * 4;
      const r = image.data[i], g = image.data[i + 1], b = image.data[i + 2];
      const value = luminance(r, g, b);
      count += 1; sumR += r; sumG += g; sumB += b; sumY += value; sumY2 += value * value;
      if (r >= 250 || g >= 250 || b >= 250) clipped += 1;
    }
  }
  const meanLuminance = sumY / count;
  return {
    meanR: sumR / count,
    meanG: sumG / count,
    meanB: sumB / count,
    meanLuminance,
    clippedRatio: clipped / count,
    luminanceStdDev: Math.sqrt(Math.max(0, sumY2 / count - meanLuminance ** 2)),
  };
}

export function evaluatePaper(stats, thresholds = PAPER_THRESHOLDS) {
  if (stats.meanLuminance < thresholds.minLuminance) return { valid: false, reason: 'paper-too-dark' };
  if (stats.clippedRatio > thresholds.maxClippedRatio) return { valid: false, reason: 'paper-overexposed' };
  const spread = Math.max(stats.meanR, stats.meanG, stats.meanB) - Math.min(stats.meanR, stats.meanG, stats.meanB);
  if (spread > thresholds.maxChannelSpread) return { valid: false, reason: 'paper-not-neutral' };
  if (stats.luminanceStdDev > thresholds.maxLuminanceStdDev) return { valid: false, reason: 'paper-not-uniform' };
  return { valid: true, reason: null };
}

export function calculateWhiteBalanceGains(stats, limits = GAIN_LIMITS) {
  const target = (stats.meanR + stats.meanG + stats.meanB) / 3;
  return {
    r: clamp(target / stats.meanR, limits.min, limits.max),
    g: clamp(target / stats.meanG, limits.min, limits.max),
    b: clamp(target / stats.meanB, limits.min, limits.max),
  };
}

export function applyWhiteBalance(image, gains) {
  const data = new Uint8ClampedArray(image.data);
  for (let i = 0; i < data.length; i += 4) {
    data[i] *= gains.r; data[i + 1] *= gains.g; data[i + 2] *= gains.b;
  }
  return { data, width: image.width, height: image.height };
}
```

- [ ] **Step 5: Run calibration tests and verify GREEN**

Run: `npm run test:camera`

Expected: all `camera-calibration` tests PASS.

- [ ] **Step 6: Commit only Task 1**

```powershell
git add package.json camera-calibration.js tests/camera-calibration.test.js
git commit -m "feat: add paper-based camera calibration"
```

---

### Task 2: Add the MediaPipe Adapter and Automatic-Capture State Machine

**Files:**
- Create: `face-detector.js`
- Create: `capture-readiness.js`
- Create: `tests/face-detector.test.js`
- Create: `tests/capture-readiness.test.js`

**Interfaces:**
- Consumes: MediaPipe module with `FilesetResolver`, `FaceDetector`, and `RunningMode`.
- Produces:
  - `createFaceDetector({ moduleLoader? }): Promise<{ detect(video, timestampMs): Detection[], close(): void }>`
  - `evaluateFace(detections, guide): { valid: boolean, reason: string | null, center?: Point }`
  - `nextCaptureState(state, observation, now): CaptureState`

- [ ] **Step 1: Write failing adapter and state-machine tests**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { createFaceDetector } from '../face-detector.js';

test('maps MediaPipe bounding boxes to normalized detections and closes cleanly', async () => {
  let closed = false;
  const detector = await createFaceDetector({
    moduleLoader: async () => ({
      FilesetResolver: { forVisionTasks: async () => ({}) },
      RunningMode: { VIDEO: 'VIDEO' },
      FaceDetector: {
        createFromOptions: async () => ({
          detectForVideo: () => ({ detections: [{ boundingBox: { originX: 64, originY: 48, width: 320, height: 240 }, categories: [{ score: 0.9 }] }] }),
          close: () => { closed = true; },
        }),
      },
    }),
  });
  assert.deepEqual(detector.detect({ videoWidth: 640, videoHeight: 480 }, 1)[0], {
    x: 0.1, y: 0.1, width: 0.5, height: 0.5, confidence: 0.9,
  });
  detector.close();
  assert.equal(closed, true);
});
```

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFace, initialCaptureState, nextCaptureState } from '../capture-readiness.js';

const guide = { x: 0.2, y: 0.08, width: 0.5, height: 0.78 };
const validFace = { x: 0.3, y: 0.2, width: 0.3, height: 0.45, confidence: 0.9 };

test('prioritizes face failures before paper failures', () => {
  assert.equal(evaluateFace([], guide).reason, 'face-missing');
  assert.equal(evaluateFace([validFace, validFace], guide).reason, 'multiple-faces');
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
```

- [ ] **Step 2: Run and verify RED**

Run: `npm run test:camera`

Expected: FAIL because `face-detector.js` and `capture-readiness.js` do not exist.

- [ ] **Step 3: Implement the replaceable MediaPipe Face Detector adapter**

Use these pinned constants:

```js
const MODULE_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/+esm';
const WASM_ROOT = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm';
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
```

Create the task with:

```js
FaceDetector.createFromOptions(vision, {
  baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
  runningMode: RunningMode.VIDEO,
  minDetectionConfidence: 0.65,
  minSuppressionThreshold: 0.3,
});
```

Map every bounding box to normalized coordinates and expose only `detect()` and `close()`. If GPU initialization fails, retry once without `delegate`.

- [ ] **Step 4: Implement face validation and capture state transitions**

Use these exact phases:

```js
export const initialCaptureState = () => ({
  phase: 'seeking',
  readySince: null,
  countdownStartedAt: null,
});
```

`evaluateFace()` rejects in this order: no face, multiple faces, low confidence, face too small (`width < 0.22`), face too large (`width > 0.55`), then center outside the guide.

`nextCaptureState()` uses `stableMs = 1000` and `countdownMs = 750`, resets on any invalid observation, and transitions:

```text
seeking -> stable -> countdown -> capture -> captured
```

- [ ] **Step 5: Run camera tests and verify GREEN**

Run: `npm run test:camera`

Expected: all calibration, adapter, and readiness tests PASS.

- [ ] **Step 6: Commit only Task 2**

```powershell
git add face-detector.js capture-readiness.js tests/face-detector.test.js tests/capture-readiness.test.js
git commit -m "feat: add guided automatic face capture"
```

---

### Task 3: Replace Upload and Manual Capture with the Guided Live Camera

**Files:**
- Modify: `index.html`
- Modify: `app.js`
- Modify: `style.css`
- Create: `tests/camera-layout.test.js`

**Interfaces:**
- Consumes: `createFaceDetector`, `samplePaper`, `evaluatePaper`, `calculateWhiteBalanceGains`, `applyWhiteBalance`, `evaluateFace`, `nextCaptureState`.
- Produces: `currentBase64` containing only the corrected JPEG and `currentPortraitUrl` for the current in-memory report.

- [ ] **Step 1: Write failing structural tests for camera-only markup**

```js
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
```

- [ ] **Step 2: Run and verify RED**

Run: `node --test tests/camera-layout.test.js`

Expected: FAIL because upload/API-key controls remain and guide elements are missing.

- [ ] **Step 3: Replace Step 1 markup**

Keep gender/style preferences. Replace API-key and input-tab sections with:

```html
<section class="camera-consent" id="cameraConsent">
  <h2>Calibrated camera analysis</h2>
  <p>Live video stays on this device. Only one calibrated portrait is sent when you choose Analyze.</p>
  <button class="btn-primary" id="startCameraBtn">Start camera</button>
</section>

<section class="camera-stage" id="cameraStage" hidden>
  <div class="camera-viewport">
    <video id="cameraVideo" autoplay muted playsinline></video>
    <div class="camera-guide face-guide" id="faceGuide" aria-hidden="true"></div>
    <div class="camera-guide paper-guide" id="paperGuide" aria-hidden="true">
      <span>WHITE PAPER</span>
    </div>
    <div class="capture-countdown" id="captureCountdown" hidden></div>
  </div>
  <p class="camera-status" id="cameraStatus" aria-live="polite">Starting camera…</p>
  <button class="btn-outline" id="retryCameraBtn" hidden>Retry camera</button>
  <button class="btn-outline" id="retakeBtn" hidden>Retake</button>
</section>
```

Keep the hidden canvas and Analyze button. Change the primary module load to:

```html
<script type="module" src="app.js"></script>
```

- [ ] **Step 4: Implement normalized camera processing**

In `app.js`:

- Define guide rectangles in normalized source coordinates:

```js
const FACE_GUIDE = { x: 0.12, y: 0.08, width: 0.52, height: 0.78 };
const PAPER_GUIDE = { x: 0.70, y: 0.34, width: 0.22, height: 0.38 };
```

- Draw each video frame to an offscreen canvas at its intrinsic dimensions.
- Run face inference at most every `100 ms`.
- Sample `PAPER_GUIDE` from the same unmirrored canvas used for calibration.
- Prioritize status messages from face result, then paper result, then stability state.
- Call automatic capture only on the single `capture` transition.
- Apply bounded gains to the full captured frame.
- Resize corrected output so neither dimension exceeds `1024`.
- Save JPEG at quality `0.85`.
- Set `currentBase64`, `currentPortraitUrl`, enable Analyze, stop tracks, and close the inference loop.
- Revoke the old object/data URL when retaking or starting over.

- [ ] **Step 5: Add camera-only styles and mirrored-coordinate safeguards**

Add responsive `.camera-viewport`, `.face-guide`, `.paper-guide`, ready/error states, countdown, and mobile rules. Mirror only the `<video>` presentation:

```css
#cameraVideo { transform: scaleX(-1); }
.camera-guide { position: absolute; pointer-events: none; }
```

Place the visible paper guide on the mirrored side corresponding to `PAPER_GUIDE`; document the mapping beside the constants and verify it in the browser.

- [ ] **Step 6: Run tests and perform the first browser smoke check**

Run:

```powershell
npm test
```

Expected: all tests PASS.

Manual check over `https://localhost` or a Vercel preview:

- permission prompt appears only after Start camera;
- no upload or API-key controls exist;
- guides align at wide and narrow viewport sizes;
- denial exposes Retry camera and never enables Analyze.

- [ ] **Step 7: Commit only Task 3**

```powershell
git add index.html app.js style.css tests/camera-layout.test.js
git commit -m "feat: require calibrated live camera capture"
```

---

### Task 4: Build the Validated Analysis Contract and Server-Side Prompt

**Files:**
- Create: `server/analysis-contract.js`
- Create: `server/prompt.js`
- Create: `tests/analysis-contract.test.js`

**Interfaces:**
- Produces:
  - `validateAnalyzeRequest(body): { image: string, language: 'en' | 'ko' }`
  - `normalizeAnalysisResult(value): AnalysisResult`
  - `buildPrompt(language): string`

- [ ] **Step 1: Write failing contract tests**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAnalyzeRequest, normalizeAnalysisResult } from '../server/analysis-contract.js';

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64');

test('accepts a small JPEG request in a supported language', () => {
  assert.deepEqual(validateAnalyzeRequest({ image: jpeg, language: 'en' }), { image: jpeg, language: 'en' });
});

test('rejects invalid language, non-JPEG data, and oversized images', () => {
  assert.throws(() => validateAnalyzeRequest({ image: jpeg, language: 'fr' }), /language/);
  assert.throws(() => validateAnalyzeRequest({ image: Buffer.from('text').toString('base64'), language: 'en' }), /JPEG/);
  assert.throws(() => validateAnalyzeRequest({ image: Buffer.alloc(1_500_001, 1).toString('base64'), language: 'en' }), /large/);
});

test('normalizes a complete supported subtype result', () => {
  const result = normalizeAnalysisResult({
    type: 'Light Summer',
    korean_name: '여름 라이트',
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
  });
  assert.equal(result.type, 'Light Summer');
});
```

- [ ] **Step 2: Run and verify RED**

Run: `npm run test:server`

Expected: FAIL because the server modules do not exist.

- [ ] **Step 3: Implement explicit allowlists and normalization**

Define:

```js
export const PERSONAL_COLOR_TYPES = Object.freeze([
  'Light Spring', 'Bright Spring', 'True Spring', 'Warm Spring',
  'Light Summer', 'Soft Summer', 'True Summer', 'Cool Summer',
  'Soft Autumn', 'True Autumn', 'Dark Autumn', 'Warm Autumn',
  'Clear Winter', 'True Winter', 'Dark Winter', 'Cool Winter',
]);
```

Require exactly the response fields listed in the design spec. Validate every hex with `/^#[0-9A-F]{6}$/i`, require non-empty arrays, cap descriptive strings at `1200` characters, and return a new normalized object rather than the raw model object.

- [ ] **Step 4: Implement the report prompt**

`buildPrompt(language)` must:

- identify the 16 allowed types verbatim;
- explain that the supplied image was white-balanced against visible white paper;
- request tone, value, chroma, description, tags, colors, makeup, hair, and accessories;
- demand JSON only;
- demand Korean descriptive values for `ko`, English for `en`;
- preserve English identifiers in `type`, `season`, `tone`, `value`, and `chroma`.

- [ ] **Step 5: Run contract tests and verify GREEN**

Run: `npm run test:server`

Expected: all analysis-contract tests PASS; later server tests may still be absent.

- [ ] **Step 6: Commit only Task 4**

```powershell
git add server/analysis-contract.js server/prompt.js tests/analysis-contract.test.js
git commit -m "feat: define validated personal color report contract"
```

---

### Task 5: Add the Secure Vercel Analysis Endpoint

**Files:**
- Create: `server/rate-limit.js`
- Create: `server/anthropic-client.js`
- Create: `api/analyze.js`
- Create: `.env.example`
- Modify: `.gitignore`
- Modify: `api.js`
- Create: `tests/rate-limit.test.js`
- Create: `tests/analyze-api.test.js`
- Create: `tests/client-api.test.js`

**Interfaces:**
- Consumes: normalized request and report contract from Task 4.
- Produces:
  - `createRateLimiter({ limit, windowMs, now? }).consume(key)`
  - `requestAnthropicAnalysis({ image, language, apiKey, fetchImpl, timeoutMs }): Promise<AnalysisResult>`
  - Vercel `POST /api/analyze`
  - browser `analyzeImage(base64, language, fetchImpl?)`

- [ ] **Step 1: Write failing limiter, endpoint, and browser-client tests**

```js
test('allows five requests and rejects the sixth in one window', () => {
  let now = 0;
  const limiter = createRateLimiter({ limit: 5, windowMs: 600_000, now: () => now });
  for (let i = 0; i < 5; i += 1) assert.equal(limiter.consume('ip').allowed, true);
  assert.equal(limiter.consume('ip').allowed, false);
  now = 600_001;
  assert.equal(limiter.consume('ip').allowed, true);
});
```

```js
test('rejects non-POST without calling Anthropic', async () => {
  const { req, res } = mockHttp({ method: 'GET' });
  await handler(req, res);
  assert.equal(res.statusCode, 405);
});

test('returns 429 when the client exceeds its budget', async () => {
  const endpoint = createAnalyzeHandler({ limiter: { consume: () => ({ allowed: false, retryAfterMs: 1000 }) } });
  const { req, res } = mockHttp({ method: 'POST', body: validBody, headers: { 'x-forwarded-for': '203.0.113.1' } });
  await endpoint(req, res);
  assert.equal(res.statusCode, 429);
});

test('does not require a browser API key', async () => {
  const response = await analyzeImage('jpeg-base64', 'en', async () => ({
    ok: true,
    json: async () => ({ type: 'Light Summer', season: 'Summer' }),
  }));
  assert.equal(response.type, 'Light Summer');
});
```

- [ ] **Step 2: Run and verify RED**

Run: `npm run test:server && npm run test:report`

Expected: FAIL because limiter, endpoint, and rewritten browser wrapper do not exist.

- [ ] **Step 3: Implement fixed-window rate limiting**

Use an in-memory `Map`, `limit = 5`, `windowMs = 600_000`, and delete expired entries on consume. Return:

```js
{ allowed: boolean, remaining: number, retryAfterMs: number }
```

Document in code that this is best-effort per warm Vercel instance and that durable storage is required before meaningful public traffic.

- [ ] **Step 4: Implement the timed Anthropic client**

Use:

```js
const CLAUDE_API_URL = 'https://api.anthropic.com/v1/messages';
const MODEL = 'claude-sonnet-4-6';
const timeoutMs = 30_000;
```

Send the JPEG as an Anthropic base64 image block and `buildPrompt(language)` as the text block. Parse optional JSON fences, call `normalizeAnalysisResult`, and map upstream authentication, rate limit, timeout, network, and invalid-response failures to internal error codes without exposing upstream bodies.

- [ ] **Step 5: Implement the Vercel boundary**

Export both:

```js
export function createAnalyzeHandler({ limiter, analyze }) { /* injected for tests */ }
export default createAnalyzeHandler({ limiter: productionLimiter, analyze: requestAnthropicAnalysis });
```

Requirements:

- `POST` only;
- JSON response headers;
- derive IP from first `x-forwarded-for` value, then `x-real-ip`, then `'unknown'`;
- return controlled `400`, `405`, `429`, `500`, `502`, and `504` responses;
- read `process.env.ANTHROPIC_API_KEY` only inside the server path;
- never include the key or raw error object in JSON.

- [ ] **Step 6: Replace browser-side Anthropic access**

Rewrite `api.js` to:

```js
export async function analyzeImage(image, language = 'en', fetchImpl = fetch) {
  const response = await fetchImpl('/api/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image, language }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Analysis failed. Please try again.');
  return payload;
}
```

Move existing outfit/makeup display helpers out of `api.js` only if they remain necessary after Task 7; do not leave prompt, model, headers, or key code in the browser.

- [ ] **Step 7: Add environment hygiene**

`.env.example`:

```dotenv
ANTHROPIC_API_KEY=
```

Append to `.gitignore`:

```gitignore
.env
.env.*
!.env.example
```

- [ ] **Step 8: Run server/client tests and verify GREEN**

Run:

```powershell
npm run test:server
npm run test:report
rg -n "anthropic-dangerous-direct-browser-access|x-api-key|sk-ant|localStorage.*key|sessionStorage.*key" index.html app.js api.js
```

Expected: tests PASS; `rg` returns no matches.

- [ ] **Step 9: Commit only Task 5**

```powershell
git add server/rate-limit.js server/anthropic-client.js api/analyze.js api.js .env.example .gitignore tests/rate-limit.test.js tests/analyze-api.test.js tests/client-api.test.js
git commit -m "feat: proxy analysis through Vercel"
```

---

### Task 6: Add the 16-Subtype Theme Catalog

**Files:**
- Create: `result-themes.js`
- Create: `tests/result-themes.test.js`

**Interfaces:**
- Consumes: validated English subtype identifier.
- Produces:
  - `SUBTYPE_THEMES`
  - `getResultTheme(type): ThemeTokens`
  - `applyResultTheme(element, type): void`

- [ ] **Step 1: Write failing completeness and safety tests**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { PERSONAL_COLOR_TYPES } from '../server/analysis-contract.js';
import { SUBTYPE_THEMES, getResultTheme } from '../result-themes.js';

const required = ['page', 'panel', 'text', 'muted', 'accent', 'border', 'emphasis'];

test('defines complete valid hex tokens for all 16 subtypes', () => {
  assert.deepEqual(Object.keys(SUBTYPE_THEMES).sort(), [...PERSONAL_COLOR_TYPES].sort());
  for (const theme of Object.values(SUBTYPE_THEMES)) {
    assert.deepEqual(Object.keys(theme).sort(), required.sort());
    assert.ok(Object.values(theme).every(value => /^#[0-9A-F]{6}$/i.test(value)));
  }
});

test('returns a neutral safe fallback for unknown types', () => {
  assert.equal(getResultTheme('Unknown').accent, '#716864');
});
```

- [ ] **Step 2: Run and verify RED**

Run: `npm run test:report`

Expected: FAIL because `result-themes.js` does not exist.

- [ ] **Step 3: Implement exact fixed tokens**

Define all 16 keys using this palette plan:

| Type | Page | Panel | Text | Muted | Accent | Border | Emphasis |
|---|---|---|---|---|---|---|---|
| Light Spring | `#FFF9EE` | `#FFF0D3` | `#5E4938` | `#8A7668` | `#E59A55` | `#E7CDA8` | `#FFF5E3` |
| Bright Spring | `#FFF8F0` | `#FFE3C4` | `#553D37` | `#81665F` | `#F06D4F` | `#F0BE9B` | `#FFEEE2` |
| True Spring | `#FFF8E8` | `#FDE7B8` | `#5C4734` | `#806B58` | `#D88A32` | `#DEB779` | `#FFF0CF` |
| Warm Spring | `#FFF7E9` | `#F6DFC0` | `#594238` | `#7C6254` | `#C87C4B` | `#D6B28F` | `#FBEBD9` |
| Light Summer | `#F8F8FC` | `#E9ECF7` | `#43485D` | `#71768B` | `#8B8FBA` | `#C9CEE0` | `#F1F2F9` |
| Soft Summer | `#F7F5F8` | `#E7E0EA` | `#4F4856` | `#776E7C` | `#927F9B` | `#CCC0D0` | `#F0EBF2` |
| True Summer | `#F5F8FC` | `#DDE8F3` | `#3D4D60` | `#68798A` | `#6489AD` | `#BDD0E2` | `#EAF1F8` |
| Cool Summer | `#F5F7FC` | `#DCE4F4` | `#3C4563` | `#65708D` | `#6578B0` | `#BBC8E2` | `#EAF0FA` |
| Soft Autumn | `#FAF7F0` | `#E9DFCC` | `#554C3F` | `#796F61` | `#988363` | `#CFC1A9` | `#F3EDE3` |
| True Autumn | `#FBF5EA` | `#E9D2AE` | `#564231` | `#7A624D` | `#A66B39` | `#D3B184` | `#F5E7D2` |
| Dark Autumn | `#F7F1E9` | `#DDC7AC` | `#47392F` | `#6D5B4D` | `#76513B` | `#BFA487` | `#EEE2D4` |
| Warm Autumn | `#FAF3E8` | `#E6C9A5` | `#533D2E` | `#785B46` | `#A76032` | `#D2A97E` | `#F3E3D0` |
| Clear Winter | `#F7F7FB` | `#E2E3F1` | `#2F3047` | `#62647C` | `#5A5DA8` | `#C4C6DD` | `#EDEEF7` |
| True Winter | `#F6F7FA` | `#DEE2EA` | `#292E3B` | `#586575` | `#3D5B91` | `#BFC7D3` | `#EBEFF4` |
| Dark Winter | `#F5F3F6` | `#DDD6E0` | `#302A36` | `#625767` | `#59445F` | `#BFB3C3` | `#ECE7EE` |
| Cool Winter | `#F4F7FB` | `#DCE5F0` | `#2C394A` | `#586A7C` | `#456C99` | `#BCCBDB` | `#E9F0F7` |

Do not calculate theme values from model-provided colors at runtime.

- [ ] **Step 4: Implement DOM application**

Set these CSS properties on the report root:

```js
--report-page
--report-panel
--report-text
--report-muted
--report-accent
--report-border
--report-emphasis
```

- [ ] **Step 5: Run report tests and verify GREEN**

Run: `npm run test:report`

Expected: all theme tests PASS.

- [ ] **Step 6: Commit only Task 6**

```powershell
git add result-themes.js tests/result-themes.test.js
git commit -m "feat: add personal color subtype themes"
```

---

### Task 7: Build the Portrait-Led Result Report and Export

**Files:**
- Modify: `index.html`
- Modify: `app.js`
- Modify: `style.css`
- Create: `tests/result-layout.test.js`

**Interfaces:**
- Consumes: normalized `AnalysisResult`, `currentPortraitUrl`, `applyResultTheme`.
- Produces: responsive report DOM and high-resolution PNG.

- [ ] **Step 1: Write failing result-structure tests**

```js
test('contains every approved report section', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  for (const id of [
    'reportPortrait', 'resultType', 'toneValue', 'valueValue', 'chromaValue',
    'recommendedPalette', 'hairColors', 'makeupGuide', 'bestWorstColors',
    'accessoryGuide',
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `missing ${id}`);
  }
});
```

- [ ] **Step 2: Run and verify RED**

Run: `node --test tests/result-layout.test.js`

Expected: FAIL because the editorial report markup does not exist.

- [ ] **Step 3: Replace the result markup with semantic report regions**

Use one `#resultReport` root with:

- `.report-identity`: title, privacy note, `#reportPortrait`, subtype, Korean name, description, tags;
- `.report-analysis`: tone/value/chroma rows;
- `.report-palette`: recommended swatches;
- `.report-hair`: circular hair-color swatches;
- `.report-makeup`: foundation/eye/blush/lip table;
- `.report-best-worst`: best and avoid swatches plus guidance;
- `.report-accessories`: metals and guidance;
- `.report-disclaimer`.

Keep Try Again and Save Result outside the report root.

- [ ] **Step 4: Rewrite result rendering around the normalized contract**

`renderResult(data)` must:

- call `applyResultTheme(resultReport, data.type)`;
- assign `reportPortrait.src = currentPortraitUrl`;
- render text with `textContent`;
- render tags and swatches from validated arrays;
- use CSS background properties only with server-validated hex values;
- render all four makeup fields;
- render hair name/hex pairs;
- render accessory metals and guidance;
- avoid `innerHTML` for model-generated strings.

- [ ] **Step 5: Implement the reference-inspired responsive grid**

Desktop/export grid:

```text
portrait + identity | analysis
portrait + identity | palette
portrait + identity | hair
makeup | best/worst | accessories
disclaimer across full width
```

Mobile order:

```text
identity -> portrait -> analysis -> palette -> hair -> makeup -> best/worst -> accessories -> disclaimer
```

Use the seven theme CSS variables for all report surfaces and text. Keep the portrait and palette visually dominant; do not saturate the full page.

- [ ] **Step 6: Update high-resolution export**

Before `html2canvas`:

- add `.is-exporting` to `#resultReport`;
- wait for `reportPortrait.decode()`;
- render at `scale: 2`, `useCORS: true`, `backgroundColor: null`;
- remove `.is-exporting` in `finally`;
- download `personal-color-<kebab-type>.png`.

- [ ] **Step 7: Run automated and visual verification**

Run:

```powershell
npm test
```

Expected: all tests PASS.

Manually render at least:

- Light Spring;
- Light Summer;
- Dark Autumn;
- Clear Winter;
- Korean Light Summer.

Verify desktop, `390 px` mobile, and exported PNG for each season.

- [ ] **Step 8: Commit only Task 7**

```powershell
git add index.html app.js style.css tests/result-layout.test.js
git commit -m "feat: render subtype-themed personal color report"
```

---

### Task 8: Integrate, Harden, and Verify the Complete Flow

**Files:**
- Modify: `app.js`
- Modify: `index.html`
- Modify: `style.css`
- Create: `tests/privacy-contract.test.js`

**Interfaces:**
- Consumes: all prior task interfaces.
- Produces: one complete camera-to-report user flow ready for Vercel preview deployment.

- [ ] **Step 1: Write the final privacy and removal regression test**

```js
test('client contains no upload path or Anthropic secret handling', async () => {
  const files = await Promise.all(['index.html', 'app.js', 'api.js'].map(name => readFile(new URL(`../${name}`, import.meta.url), 'utf8')));
  const client = files.join('\n');
  assert.doesNotMatch(client, /fileInput|uploadPanel|dragover|DataTransfer/);
  assert.doesNotMatch(client, /ANTHROPIC_API_KEY|x-api-key|sk-ant|dangerous-direct-browser/);
});
```

- [ ] **Step 2: Run the entire suite and verify RED or GREEN honestly**

Run:

```powershell
npm test
```

Expected before cleanup: record any integration failure exactly; do not proceed until every failure is understood.

- [ ] **Step 3: Complete lifecycle cleanup**

Ensure one `resetCaptureSession()`:

- cancels `requestAnimationFrame`;
- invalidates pending countdown state;
- closes MediaPipe detector;
- stops every media track;
- clears corrected canvases and base64;
- revokes the portrait URL;
- disables Analyze;
- restores the consent/start state.

Call it on Try Again, page hide, and before starting a replacement stream.

- [ ] **Step 4: Complete accessible and recoverable states**

- Camera instructions use `aria-live="polite"`.
- Retry camera receives focus after initialization errors.
- Countdown respects `prefers-reduced-motion`.
- Buttons expose visible `:focus-visible`.
- Analyze preserves the captured preview on retryable API failure.
- Result images have meaningful alternative text.

- [ ] **Step 5: Run full automated verification**

Run:

```powershell
npm test
rg -n "fileInput|uploadPanel|dragover|DataTransfer|ANTHROPIC_API_KEY|x-api-key|sk-ant|dangerous-direct-browser" index.html app.js api.js
git diff --check
```

Expected:

- all tests PASS;
- `rg` returns no matches;
- `git diff --check` returns no whitespace errors.

- [ ] **Step 6: Run Vercel-preview browser verification**

Set `ANTHROPIC_API_KEY` in Vercel, deploy a preview, and verify:

1. Camera requires HTTPS and starts only after the user action.
2. Missing/multiple/misframed face blocks capture.
3. Dark, clipped, colored, or non-uniform paper blocks capture.
4. Valid face and paper held for `1000 ms` starts the countdown.
5. Losing validity cancels the countdown.
6. Exactly one corrected still is captured.
7. Retake releases and reacquires the stream.
8. Analyze sends no API key and returns a complete report.
9. All four seasons select the expected subtype theme.
10. PNG contains portrait, all report sections, and the active theme.
11. Starting over removes the prior portrait from memory and UI.

- [ ] **Step 7: Commit final integration fixes**

```powershell
git add app.js index.html style.css tests/privacy-contract.test.js
git commit -m "test: verify calibrated analysis flow"
```

Do not create an empty commit if no Task 8 source changes were required; commit the regression test with any lifecycle/accessibility fixes.

## Completion Gate

Before declaring implementation complete:

- Run `npm test` and report the exact pass/fail count.
- Run the secret/upload `rg` scan and confirm zero matches.
- Run `git diff --check`.
- Inspect `git status --short` and distinguish pre-existing user changes from implementation changes.
- Verify the live Vercel preview on at least one desktop and one mobile-sized browser.
- Confirm the Anthropic key is absent from browser source, storage, and request headers.
- Confirm the captured portrait is not persisted after reload or Try Again.
