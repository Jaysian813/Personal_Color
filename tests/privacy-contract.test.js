import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { applyResultTheme } from '../result-themes.js';

const readSource = name => readFile(new URL(`../${name}`, import.meta.url), 'utf8');

function functionBody(source, signature) {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, `missing ${signature}`);
  const open = source.indexOf('{', start);
  let depth = 0;

  for (let index = open; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    if (source[index] === '}') depth -= 1;
    if (depth === 0) return source.slice(open + 1, index);
  }

  assert.fail(`unterminated ${signature}`);
}

test('client contains no upload path or Anthropic secret handling', async () => {
  const files = await Promise.all(
    ['index.html', 'app.js', 'api.js'].map(readSource),
  );
  const client = files.join('\n');

  assert.doesNotMatch(client, /fileInput|uploadPanel|dragover|DataTransfer/);
  assert.doesNotMatch(
    client,
    /ANTHROPIC_API_KEY|x-api-key|sk-ant|dangerous-direct-browser/,
  );
});

test('app imports its API module and removes obsolete inspiration preferences', async () => {
  const [html, app, css] = await Promise.all(
    ['index.html', 'app.js', 'style.css'].map(readSource),
  );

  assert.match(app, /import\s*{\s*analyzeImage\s*}\s*from\s*['"]\.\/api\.js['"]/);
  assert.doesNotMatch(html, /<script[^>]+src=["']api\.js["']/i);
  assert.doesNotMatch(
    [html, app, css].join('\n'),
    /pref_gender|pref_style|currentGender|currentStyle|data-pref|pref-btn|pref-group|pref-options|preference-section/,
  );
});

test('one capture reset owns every camera and portrait cleanup responsibility', async () => {
  const app = await readSource('app.js');
  const reset = functionBody(app, 'function resetCaptureSession()');
  const start = functionBody(app, 'async function startCamera()');
  const tryAgain = functionBody(
    app,
    "tryAgainBtn.addEventListener('click', () =>",
  );

  assert.match(reset, /cancelAnimationFrame\(cameraFrameId\)/);
  assert.match(reset, /captureState\s*=\s*initialCaptureState\(\)/);
  assert.match(reset, /faceDetector\.close\(\)/);
  assert.match(reset, /cameraStream\.getTracks\(\)\.forEach\(track\s*=>\s*track\.stop\(\)\)/);
  assert.match(reset, /currentBase64\s*=\s*null/);
  assert.match(reset, /canvas\.width\s*=\s*0/);
  assert.match(reset, /canvas\.height\s*=\s*0/);
  assert.match(reset, /frameCanvas\.width\s*=\s*0/);
  assert.match(reset, /frameCanvas\.height\s*=\s*0/);
  assert.match(reset, /revokePortraitUrl\(\)/);
  assert.match(reset, /updateAnalyzeBtn\(\)/);
  assert.match(reset, /cameraConsent\.hidden\s*=\s*false/);
  assert.match(reset, /cameraStage\.hidden\s*=\s*true/);
  assert.match(start, /^\s*resetCaptureSession\(\)/);
  assert.match(tryAgain, /resetCaptureSession\(\)/);
  assert.match(
    app,
    /window\.addEventListener\(['"]pagehide['"],\s*resetCaptureSession\)/,
  );
});

test('camera and retry states remain accessible and recoverable', async () => {
  const [html, app, css] = await Promise.all(
    ['index.html', 'app.js', 'style.css'].map(readSource),
  );
  const cameraError = functionBody(app, 'function showCameraError()');
  const analyze = functionBody(
    app,
    "analyzeBtn.addEventListener('click', async () =>",
  );

  assert.match(html, /id=["']cameraStatus["'][^>]*aria-live=["']polite["']/);
  assert.match(cameraError, /retryCameraBtn\.focus\(\)/);
  assert.doesNotMatch(analyze, /clearCapture\(\)|resetCaptureSession\(\)/);
  assert.match(app, /reportPortrait\.alt\s*=\s*`[^`]*\$\{data\.type\}[^`]*`/);
  assert.match(css, /:focus-visible[\s\S]*outline:/);
  assert.match(
    css,
    /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*\.capture-countdown[\s\S]*animation:\s*none/,
  );
});

test('all seven selected theme properties reach the report root', () => {
  const values = new Map();
  const report = {
    style: {
      setProperty(name, value) {
        values.set(name, value);
      },
    },
  };

  applyResultTheme(report, 'Bright Spring');

  assert.deepEqual([...values.keys()], [
    '--report-page',
    '--report-panel',
    '--report-text',
    '--report-muted',
    '--report-accent',
    '--report-border',
    '--report-emphasis',
  ]);
  assert.deepEqual([...values.values()], [
    '#FFF8F0',
    '#FFE3C4',
    '#553D37',
    '#81665F',
    '#F06D4F',
    '#F0BE9B',
    '#FFEEE2',
  ]);
});

test('mobile report order follows the semantic reading order', async () => {
  const css = await readSource('style.css');
  const mobileStart = css.indexOf('@media (max-width: 760px)');
  const reducedMotionStart = css.indexOf('@media (prefers-reduced-motion:', mobileStart);
  const mobile = css.slice(mobileStart, reducedMotionStart);

  assert.ok(mobileStart >= 0, 'missing report mobile breakpoint');
  assert.match(
    mobile,
    /grid-template-areas:\s*"identity"\s*"analysis"\s*"palette"\s*"hair"\s*"makeup"\s*"best"\s*"accessories"\s*"disclaimer"/,
  );
});

test('PNG export uses a kebab subtype filename and always removes export state', async () => {
  const app = await readSource('app.js');
  const save = functionBody(
    app,
    "saveBtn.addEventListener('click', async () =>",
  );

  assert.match(save, /\.toLowerCase\(\)/);
  assert.match(save, /\.replace\(\/\[\^a-z0-9\]\+\/g,\s*['"]-['"]\)/);
  assert.match(save, /link\.download\s*=\s*`personal-color-\$\{kebabType\}\.png`/);
  assert.match(
    save,
    /try\s*{[\s\S]*}\s*finally\s*{\s*resultReport\.classList\.remove\(['"]is-exporting['"]\)/,
  );
});
