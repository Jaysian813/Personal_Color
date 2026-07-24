import {
  samplePaper,
  evaluatePaper,
  calculateWhiteBalanceGains,
  applyWhiteBalance,
} from './camera-calibration.js';
import { createFaceDetector } from './face-detector.js';
import {
  evaluateFace,
  initialCaptureState,
  nextCaptureState,
} from './capture-readiness.js';
import { analyzeImage } from './api.js';
import { applyResultTheme } from './result-themes.js';

// ── State ──────────────────────────────────────────
let currentBase64 = null;
let currentPortraitUrl = null;
let cameraStream = null;
let faceDetector = null;
let cameraFrameId = null;
let captureSessionGeneration = 0;
let analysisController = null;
let captureState = initialCaptureState();
let lastFaceInferenceAt = -Infinity;
let lastFaceResult = { valid: false, reason: 'face-missing' };
let currentResultType = 'personal-color';
let currentLang    = sessionStorage.getItem('pref_lang')    || 'en';

const FACE_INFERENCE_INTERVAL_MS = 100;
const MAX_CAPTURE_DIMENSION = 1024;
const JPEG_QUALITY = 0.85;

// Source coordinates are unmirrored. Because only the video presentation is
// mirrored, visible guide positions use left = 1 - source.x - source.width.
const FACE_GUIDE = { x: 0.12, y: 0.08, width: 0.52, height: 0.78 };
const PAPER_GUIDE = { x: 0.70, y: 0.34, width: 0.22, height: 0.38 };

// ── DOM refs ───────────────────────────────────────
const stepPanelIds = { 1: 'step1', 2: 'step2', 3: 'step3' };
const wizardStepEls = document.querySelectorAll('.wizard-step');
const wizardLineEls = document.querySelectorAll('.wizard-line');

const cameraConsent     = document.getElementById('cameraConsent');
const cameraStage       = document.getElementById('cameraStage');
const cameraVideo       = document.getElementById('cameraVideo');
const faceGuide         = document.getElementById('faceGuide');
const paperGuide        = document.getElementById('paperGuide');
const cameraStatus      = document.getElementById('cameraStatus');
const captureCountdown  = document.getElementById('captureCountdown');
const startCameraBtn    = document.getElementById('startCameraBtn');
const retryCameraBtn    = document.getElementById('retryCameraBtn');
const retakeBtn         = document.getElementById('retakeBtn');
const canvas            = document.getElementById('canvas');
const frameCanvas       = document.createElement('canvas');
const step1Error        = document.getElementById('step1Error');
const analyzeBtn        = document.getElementById('analyzeBtn');
const tryAgainBtn       = document.getElementById('tryAgainBtn');
const saveBtn           = document.getElementById('saveBtn');
const resultReport      = document.getElementById('resultReport');
const reportPortrait    = document.getElementById('reportPortrait');

// ── Wizard ─────────────────────────────────────────
function showStep(n) {
  [1, 2, 3].forEach(i => {
    document.getElementById(stepPanelIds[i]).hidden = i !== n;
  });
  wizardStepEls.forEach((el, i) => {
    const stepNum = i + 1;
    el.classList.toggle('active', stepNum === n);
    el.classList.toggle('done', stepNum < n);
    el.querySelector('span').textContent = stepNum < n ? '✓' : stepNum;
  });
  wizardLineEls.forEach((el, i) => el.classList.toggle('done', i + 1 < n));
}

// ── Helpers ────────────────────────────────────────
function showError(el, msg) { el.textContent = msg; el.hidden = false; }
function hideError(el)      { el.textContent = ''; el.hidden = true; }
function updateAnalyzeBtn() {
  analyzeBtn.disabled = !currentBase64;
}

function clearRenderedReport() {
  for (const id of [
    'seasonLabel',
    'resultType',
    'resultKorean',
    'resultDesc',
    'toneValue',
    'valueValue',
    'chromaValue',
    'bestWorstGuidance',
    'accessoryGuidance',
  ]) {
    document.getElementById(id).textContent = '';
  }
  for (const id of [
    'resultTags',
    'recommendedPalette',
    'bestPalette',
    'avoidPalette',
    'hairColors',
    'makeupGuide',
    'accessoryMetals',
  ]) {
    document.getElementById(id).replaceChildren();
  }
  currentResultType = 'personal-color';
}

// ── Camera ─────────────────────────────────────────
const FACE_MESSAGES = {
  'face-missing': 'Center one face inside the oval.',
  'multiple-faces': 'Only one person can be in the frame.',
  'face-low-confidence': 'Hold still so the camera can find your face.',
  'face-too-small': 'Move closer to the camera.',
  'face-too-large': 'Move slightly farther from the camera.',
  'face-outside-guide': 'Move your face into the oval.',
};

const PAPER_MESSAGES = {
  'paper-too-dark': 'Move the white paper into brighter light.',
  'paper-overexposed': 'Reduce glare on the white paper.',
  'paper-not-neutral': 'Use plain white paper without a color cast.',
  'paper-not-uniform': 'Keep the white paper flat and evenly lit.',
};

function revokePortraitUrl() {
  if (currentPortraitUrl?.startsWith('blob:')) URL.revokeObjectURL(currentPortraitUrl);
  currentPortraitUrl = null;
}

function releaseCameraResources() {
  if (cameraFrameId !== null) cancelAnimationFrame(cameraFrameId);
  cameraFrameId = null;
  if (faceDetector) faceDetector.close();
  faceDetector = null;
  if (cameraStream) cameraStream.getTracks().forEach(track => track.stop());
  cameraStream = null;
  cameraVideo.srcObject = null;
}

function resetCaptureSession() {
  captureSessionGeneration += 1;
  if (analysisController) analysisController.abort();
  analysisController = null;
  if (cameraFrameId !== null) cancelAnimationFrame(cameraFrameId);
  cameraFrameId = null;
  captureState = initialCaptureState();
  if (faceDetector) faceDetector.close();
  faceDetector = null;
  if (cameraStream) cameraStream.getTracks().forEach(track => track.stop());
  cameraStream = null;
  cameraVideo.srcObject = null;
  currentBase64 = null;
  revokePortraitUrl();
  cameraVideo.removeAttribute('poster');
  reportPortrait.removeAttribute('src');
  reportPortrait.alt = '';
  canvas.width = 0;
  canvas.height = 0;
  frameCanvas.width = 0;
  frameCanvas.height = 0;
  captureCountdown.hidden = true;
  retryCameraBtn.hidden = true;
  retakeBtn.hidden = true;
  cameraConsent.hidden = false;
  cameraStage.hidden = true;
  clearRenderedReport();
  hideError(step1Error);
  updateAnalyzeBtn();
  showStep(1);
}

function setGuideState(element, ready) {
  element.classList.toggle('is-ready', ready);
  element.classList.toggle('is-error', !ready);
}

function showCameraError() {
  releaseCameraResources();
  cameraStage.classList.remove('is-ready', 'is-captured');
  cameraStage.classList.add('is-error');
  cameraStatus.textContent = 'Camera access was denied or unavailable. Allow access, then retry.';
  captureCountdown.hidden = true;
  retryCameraBtn.hidden = false;
  retakeBtn.hidden = true;
  updateAnalyzeBtn();
  retryCameraBtn.focus();
}

function renderCaptureStatus(faceResult, paperResult, now) {
  const ready = faceResult.valid && paperResult.valid;
  setGuideState(faceGuide, faceResult.valid);
  setGuideState(paperGuide, paperResult.valid);
  cameraStage.classList.toggle('is-ready', ready);

  if (!faceResult.valid) {
    cameraStatus.textContent = FACE_MESSAGES[faceResult.reason];
    captureCountdown.hidden = true;
    return;
  }
  if (!paperResult.valid) {
    cameraStatus.textContent = PAPER_MESSAGES[paperResult.reason];
    captureCountdown.hidden = true;
    return;
  }

  if (captureState.phase === 'countdown') {
    const remaining = Math.max(0, 750 - (now - captureState.countdownStartedAt));
    captureCountdown.textContent = Math.max(1, Math.ceil(remaining / 250));
    captureCountdown.hidden = false;
    cameraStatus.textContent = 'Hold still — capturing…';
    return;
  }

  captureCountdown.hidden = true;
  cameraStatus.textContent = captureState.phase === 'stable'
    ? 'Calibration ready. Hold still.'
    : 'Face and paper detected. Keep them steady.';
}

function canvasToBlob(target) {
  return new Promise(resolve => target.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
}

async function captureCorrectedFrame(sourceImage, paperStats, sessionGeneration) {
  releaseCameraResources();
  cameraStage.classList.add('is-captured');
  cameraStatus.textContent = 'Calibrating portrait…';
  captureCountdown.hidden = true;

  const gains = calculateWhiteBalanceGains(paperStats);
  const corrected = applyWhiteBalance(sourceImage, gains);
  frameCanvas.getContext('2d').putImageData(
    new ImageData(corrected.data, corrected.width, corrected.height),
    0,
    0,
  );

  const scale = Math.min(
    1,
    MAX_CAPTURE_DIMENSION / corrected.width,
    MAX_CAPTURE_DIMENSION / corrected.height,
  );
  canvas.width = Math.round(corrected.width * scale);
  canvas.height = Math.round(corrected.height * scale);
  canvas.getContext('2d').drawImage(frameCanvas, 0, 0, canvas.width, canvas.height);

  const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  const blob = await canvasToBlob(canvas);
  if (sessionGeneration !== captureSessionGeneration) return;
  currentBase64 = dataUrl.split(',')[1];
  currentPortraitUrl = blob ? URL.createObjectURL(blob) : dataUrl;
  cameraVideo.poster = currentPortraitUrl;
  cameraStatus.textContent = 'Portrait calibrated. Choose Analyze or retake it.';
  retakeBtn.hidden = false;
  updateAnalyzeBtn();
}

function scheduleCameraFrame(sessionGeneration) {
  cameraFrameId = requestAnimationFrame(
    now => processCameraFrame(now, sessionGeneration),
  );
}

function processCameraFrame(now, sessionGeneration) {
  if (sessionGeneration !== captureSessionGeneration) return;
  if (!faceDetector || !cameraStream || cameraVideo.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    scheduleCameraFrame(sessionGeneration);
    return;
  }

  try {
    frameCanvas.width = cameraVideo.videoWidth;
    frameCanvas.height = cameraVideo.videoHeight;
    const context = frameCanvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(cameraVideo, 0, 0, frameCanvas.width, frameCanvas.height);
    const frame = context.getImageData(0, 0, frameCanvas.width, frameCanvas.height);

    if (now - lastFaceInferenceAt >= FACE_INFERENCE_INTERVAL_MS) {
      lastFaceResult = evaluateFace(faceDetector.detect(cameraVideo, now), FACE_GUIDE);
      lastFaceInferenceAt = now;
    }

    const paperStats = samplePaper(frame, PAPER_GUIDE);
    const paperResult = evaluatePaper(paperStats);
    const previousPhase = captureState.phase;
    captureState = nextCaptureState(
      captureState,
      { ready: lastFaceResult.valid && paperResult.valid },
      now,
    );
    renderCaptureStatus(lastFaceResult, paperResult, now);

    if (previousPhase !== 'capture' && captureState.phase === 'capture') {
      void captureCorrectedFrame(frame, paperStats, sessionGeneration)
        .catch(() => {
          if (sessionGeneration === captureSessionGeneration) showCameraError();
        });
      return;
    }
  } catch {
    showCameraError();
    return;
  }

  scheduleCameraFrame(sessionGeneration);
}

async function startCamera() {
  resetCaptureSession();
  const sessionGeneration = captureSessionGeneration;
  lastFaceInferenceAt = -Infinity;
  lastFaceResult = { valid: false, reason: 'face-missing' };
  cameraConsent.hidden = true;
  cameraStage.hidden = false;
  cameraStage.classList.remove('is-ready', 'is-error', 'is-captured');
  setGuideState(faceGuide, false);
  setGuideState(paperGuide, false);
  cameraStatus.textContent = 'Starting camera…';
  captureCountdown.hidden = true;
  retryCameraBtn.hidden = true;
  retakeBtn.hidden = true;

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user' },
      audio: false,
    });
    if (sessionGeneration !== captureSessionGeneration) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    cameraStream = stream;
    cameraVideo.srcObject = stream;
    await cameraVideo.play();
    if (sessionGeneration !== captureSessionGeneration) return;
    cameraStage.style.setProperty(
      '--camera-aspect',
      `${cameraVideo.videoWidth} / ${cameraVideo.videoHeight}`,
    );
    const detector = await createFaceDetector();
    if (sessionGeneration !== captureSessionGeneration) {
      detector.close();
      return;
    }
    faceDetector = detector;
    scheduleCameraFrame(sessionGeneration);
  } catch {
    if (sessionGeneration === captureSessionGeneration) showCameraError();
  }
}

startCameraBtn.addEventListener('click', startCamera);
retryCameraBtn.addEventListener('click', startCamera);
retakeBtn.addEventListener('click', startCamera);

// ── Analyze ────────────────────────────────────────
analyzeBtn.addEventListener('click', async () => {
  hideError(step1Error);
  if (analysisController) analysisController.abort();
  const sessionGeneration = captureSessionGeneration;
  const controller = new AbortController();
  analysisController = controller;
  showStep(2);
  try {
    const result = await analyzeImage(currentBase64, currentLang, {
      signal: controller.signal,
    });
    if (
      controller.signal.aborted
      || sessionGeneration !== captureSessionGeneration
      || analysisController !== controller
    ) return;
    renderResult(result);
    showStep(3);
  } catch (err) {
    if (
      controller.signal.aborted
      || sessionGeneration !== captureSessionGeneration
      || analysisController !== controller
    ) return;
    showStep(1);
    showError(step1Error, err.message);
  } finally {
    if (analysisController === controller) analysisController = null;
  }
});

// ── Result rendering ───────────────────────────────
function element(tagName, className, text) {
  const node = document.createElement(tagName);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderTags(container, tags) {
  const nodes = tags.map(tag => element('span', 'report-tag', tag));
  container.replaceChildren(...nodes);
}

function renderColorSwatches(container, colors, compact = false) {
  const nodes = colors.map(({ name, hex }) => {
    const swatch = element('div', compact ? 'color-swatch is-compact' : 'color-swatch');
    const color = element('span', 'color-swatch-chip');
    color.style.backgroundColor = hex;
    color.title = name;
    const label = element('span', 'color-swatch-name', name);
    swatch.append(color, label);
    return swatch;
  });
  container.replaceChildren(...nodes);
}

function renderHairColors(container, colors) {
  const nodes = colors.map(({ name, hex }) => {
    const item = element('div', 'hair-color');
    const color = element('span', 'hair-color-chip');
    color.style.backgroundColor = hex;
    color.title = name;
    const copy = element('span', 'hair-color-copy');
    copy.append(
      element('strong', 'hair-color-name', name),
      element('span', 'hair-color-hex', hex.toUpperCase()),
    );
    item.append(color, copy);
    return item;
  });
  container.replaceChildren(...nodes);
}

function renderMakeupGuide(container, makeup) {
  const fields = [
    ['Foundation', makeup.foundation],
    ['Eye', makeup.eye],
    ['Blush', makeup.blush],
    ['Lip', makeup.lip],
  ];
  const rows = fields.map(([label, value]) => {
    const row = document.createElement('tr');
    const heading = element('th', null, label);
    heading.scope = 'row';
    row.append(heading, element('td', null, value));
    return row;
  });
  container.replaceChildren(...rows);
}

function renderMetals(container, metals) {
  const nodes = metals.map(metal => element('span', 'metal-tag', metal));
  container.replaceChildren(...nodes);
}

function renderResult(data) {
  applyResultTheme(resultReport, data.type);
  currentResultType = data.type;

  reportPortrait.src = currentPortraitUrl;
  reportPortrait.alt = `Calibrated portrait for ${data.type}`;
  document.getElementById('seasonLabel').textContent = `${data.season} · ${data.tone}`;
  document.getElementById('resultType').textContent = data.type;
  document.getElementById('resultKorean').textContent = data.korean_name;
  document.getElementById('resultDesc').textContent = data.description;
  document.getElementById('toneValue').textContent = data.tone;
  document.getElementById('valueValue').textContent = data.value;
  document.getElementById('chromaValue').textContent = data.chroma;

  renderTags(document.getElementById('resultTags'), data.tags);
  renderColorSwatches(
    document.getElementById('recommendedPalette'),
    data.recommended_colors,
  );
  renderColorSwatches(
    document.getElementById('bestPalette'),
    data.recommended_colors.slice(0, 3),
    true,
  );
  renderColorSwatches(
    document.getElementById('avoidPalette'),
    data.avoid_colors,
    true,
  );
  renderHairColors(document.getElementById('hairColors'), data.hair_colors);
  renderMakeupGuide(document.getElementById('makeupGuide'), data.makeup);
  renderMetals(document.getElementById('accessoryMetals'), data.accessories.metals);

  document.getElementById('bestWorstGuidance').textContent =
    'Let your best colors lead near the face. Use avoid colors farther away or in smaller accents.';
  document.getElementById('accessoryGuidance').textContent = data.accessories.guidance;
}

// ── Try again ──────────────────────────────────────
tryAgainBtn.addEventListener('click', () => {
  resetCaptureSession();
  hideError(step1Error);
  showStep(1);
});

window.addEventListener('pagehide', resetCaptureSession);

// ── Save as PNG ────────────────────────────────────
saveBtn.addEventListener('click', async () => {
  resultReport.classList.add('is-exporting');
  try {
    await reportPortrait.decode();
    const snap = await html2canvas(resultReport, {
      scale: 2,
      useCORS: true,
      backgroundColor: null,
    });
    const kebabType = currentResultType
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const link = document.createElement('a');
    link.download = `personal-color-${kebabType}.png`;
    link.href = snap.toDataURL('image/png');
    link.click();
  } finally {
    resultReport.classList.remove('is-exporting');
  }
});

// ── Language selector ──────────────────────────────
const langSelect = document.getElementById('langSelect');
langSelect.value = currentLang;
langSelect.addEventListener('change', () => {
  currentLang = langSelect.value;
  sessionStorage.setItem('pref_lang', currentLang);
});

// ── Init ───────────────────────────────────────────
updateAnalyzeBtn();
showStep(1);
