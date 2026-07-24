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

// ── State ──────────────────────────────────────────
let currentBase64 = null;
let currentPortraitUrl = null;
let cameraStream = null;
let faceDetector = null;
let cameraFrameId = null;
let captureState = initialCaptureState();
let lastFaceInferenceAt = -Infinity;
let lastFaceResult = { valid: false, reason: 'face-missing' };
let currentSeason  = 'Spring';
let currentGender  = sessionStorage.getItem('pref_gender')  || 'f';
let currentStyle   = sessionStorage.getItem('pref_style')   || 'casual';
let currentLang    = sessionStorage.getItem('pref_lang')    || 'en';
let currentPalette = [];

const FACE_INFERENCE_INTERVAL_MS = 100;
const MAX_CAPTURE_DIMENSION = 1024;
const JPEG_QUALITY = 0.85;

// Source coordinates are unmirrored. Because only the video presentation is
// mirrored, visible guide positions use left = 1 - source.x - source.width.
const FACE_GUIDE = { x: 0.12, y: 0.08, width: 0.52, height: 0.78 };
const PAPER_GUIDE = { x: 0.70, y: 0.34, width: 0.22, height: 0.38 };

const OUTFIT_TIPS = {
  springfall: {
    casual:   'Light layers in your palette tones',
    formal:   'A structured blazer in your palette shades',
    street:   'Jacket layering in your accent colors',
    romantic: 'Flowy layers in your softest palette tones',
  },
  summer: {
    casual:   'Breathable casual pieces in your palette',
    formal:   'Crisp lightweight linen in your palette',
    street:   'Relaxed oversized fit in your light shades',
    romantic: 'A breezy dress in your delicate palette tones',
  },
  winter: {
    casual:   'A cozy knit or puffer in your palette',
    formal:   'A wool coat in your deepest palette shades',
    street:   'Bold layering with your palette\'s accent color',
    romantic: 'Soft, draped layers in your muted palette tones',
  },
};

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
const inspoTabs         = document.querySelectorAll('.inspo-tab');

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

// ── Preferences ───────────────────────────────────
document.querySelectorAll('.pref-btn').forEach(btn => {
  if (btn.dataset.value === currentGender || btn.dataset.value === currentStyle) {
    btn.classList.add('active');
    btn.closest('.pref-options').querySelectorAll('.pref-btn').forEach(b => {
      if (b !== btn) b.classList.remove('active');
    });
  }
  btn.addEventListener('click', () => {
    const group = btn.closest('.pref-options');
    group.querySelectorAll('.pref-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    if (btn.dataset.pref === 'gender') {
      currentGender = btn.dataset.value;
      sessionStorage.setItem('pref_gender', currentGender);
    } else {
      currentStyle = btn.dataset.value;
      sessionStorage.setItem('pref_style', currentStyle);
    }
  });
});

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

function clearCapture() {
  currentBase64 = null;
  revokePortraitUrl();
  cameraVideo.removeAttribute('poster');
  canvas.width = 0;
  canvas.height = 0;
  updateAnalyzeBtn();
}

function stopInferenceLoop() {
  if (cameraFrameId !== null) cancelAnimationFrame(cameraFrameId);
  cameraFrameId = null;
  if (faceDetector) faceDetector.close();
  faceDetector = null;
}

function stopCamera() {
  stopInferenceLoop();
  if (cameraStream) cameraStream.getTracks().forEach(track => track.stop());
  cameraStream = null;
  cameraVideo.srcObject = null;
}

function setGuideState(element, ready) {
  element.classList.toggle('is-ready', ready);
  element.classList.toggle('is-error', !ready);
}

function showCameraError() {
  stopCamera();
  cameraStage.classList.remove('is-ready', 'is-captured');
  cameraStage.classList.add('is-error');
  cameraStatus.textContent = 'Camera access was denied or unavailable. Allow access, then retry.';
  captureCountdown.hidden = true;
  retryCameraBtn.hidden = false;
  retakeBtn.hidden = true;
  updateAnalyzeBtn();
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

async function captureCorrectedFrame(sourceImage, paperStats) {
  stopCamera();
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
  currentBase64 = dataUrl.split(',')[1];
  currentPortraitUrl = blob ? URL.createObjectURL(blob) : dataUrl;
  cameraVideo.poster = currentPortraitUrl;
  cameraStatus.textContent = 'Portrait calibrated. Choose Analyze or retake it.';
  retakeBtn.hidden = false;
  updateAnalyzeBtn();
}

function processCameraFrame(now) {
  if (!faceDetector || !cameraStream || cameraVideo.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    cameraFrameId = requestAnimationFrame(processCameraFrame);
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
      void captureCorrectedFrame(frame, paperStats).catch(showCameraError);
      return;
    }
  } catch {
    showCameraError();
    return;
  }

  cameraFrameId = requestAnimationFrame(processCameraFrame);
}

async function startCamera() {
  stopCamera();
  clearCapture();
  captureState = initialCaptureState();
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
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user' },
      audio: false,
    });
    cameraVideo.srcObject = cameraStream;
    await cameraVideo.play();
    cameraStage.style.setProperty(
      '--camera-aspect',
      `${cameraVideo.videoWidth} / ${cameraVideo.videoHeight}`,
    );
    faceDetector = await createFaceDetector();
    cameraFrameId = requestAnimationFrame(processCameraFrame);
  } catch {
    showCameraError();
  }
}

startCameraBtn.addEventListener('click', startCamera);
retryCameraBtn.addEventListener('click', startCamera);
retakeBtn.addEventListener('click', startCamera);

// ── Analyze ────────────────────────────────────────
analyzeBtn.addEventListener('click', async () => {
  hideError(step1Error);
  showStep(2);
  try {
    const result = await analyzeImage(currentBase64, currentLang);
    currentSeason = result.season;
    renderResult(result);
    showStep(3);
  } catch (err) {
    showStep(1);
    showError(step1Error, err.message);
  }
});

// ── Result rendering ───────────────────────────────
const BADGE_STYLES = {
  Spring: { bg: '#FFF4E0', color: '#C47A3A' },
  Summer: { bg: '#F0F4FF', color: '#4A6FA5' },
  Autumn: { bg: '#FFF8F0', color: '#A0522D' },
  Winter: { bg: '#F0F0F8', color: '#4B4B7A' },
};

function swatchHTML({ name, hex }) {
  return `<div class="swatch">
    <div class="swatch-circle" style="background:${hex}" title="${name}"></div>
    <div class="swatch-name">${name}</div>
  </div>`;
}

function renderResult(data) {
  const style = BADGE_STYLES[data.season] ?? BADGE_STYLES.Spring;
  const badge = document.getElementById('seasonBadge');
  badge.style.background = style.bg;
  badge.querySelector('.badge-dot').style.background = style.color;
  const badgeLabel = document.getElementById('badgeLabel');
  badgeLabel.style.color = style.color;
  badgeLabel.textContent = `${data.season} · ${data.tone}`;

  document.getElementById('resultType').textContent   = data.type;
  document.getElementById('resultKorean').textContent = data.korean_name;
  document.getElementById('resultDesc').textContent   = data.description;

  document.getElementById('recommendedPalette').innerHTML =
    data.recommended_colors.map(swatchHTML).join('');
  document.getElementById('avoidPalette').innerHTML =
    data.avoid_colors.map(swatchHTML).join('');

  document.getElementById('makeupGrid').innerHTML = [
    { cat: 'Foundation', val: data.makeup.foundation },
    { cat: 'Lip',        val: data.makeup.lip        },
    { cat: 'Blush',      val: data.makeup.blush      },
    { cat: 'Eye',        val: data.makeup.eye        },
  ].map(({ cat, val }) =>
    `<div class="makeup-item"><div class="makeup-cat">${cat}</div><div class="makeup-val">${val}</div></div>`
  ).join('');

  document.getElementById('hairTags').innerHTML =
    data.hair.map(h => `<span class="hair-tag">${h}</span>`).join('');

  currentPalette = data.recommended_colors;
  renderOutfits();
  inspoTabs.forEach(t => {
    t.classList.toggle('active', t.dataset.inspo === 'outfits');
    t.onclick = () => {
      inspoTabs.forEach(x => x.classList.remove('active'));
      t.classList.add('active');
      if (t.dataset.inspo === 'outfits') renderOutfits();
      else renderMakeup();
    };
  });
}

function renderOutfits() {
  const urls = getOutfitUrls(currentGender, currentStyle);
  const swatches = currentPalette.slice(0, 3).map(c =>
    `<div class="inspo-swatch-sm" style="background:${c.hex}" title="${c.name}"></div>`
  ).join('');
  const seasons = [
    { key: 'springfall', label: 'Spring · Fall' },
    { key: 'summer',     label: 'Summer' },
    { key: 'winter',     label: 'Winter' },
  ];
  document.getElementById('inspoGrid').innerHTML = seasons.map(({ key, label }) =>
    `<div class="inspo-season-card">
      <div class="inspo-season-label">${label}</div>
      <img class="inspo-img" src="${urls[key]}" alt="${label} outfit" loading="lazy"
        onerror="this.style.display='none';this.parentElement.classList.add('inspo-img-error')">
      <div class="inspo-season-foot">
        <div class="inspo-season-tip">${OUTFIT_TIPS[key][currentStyle]}</div>
        <div class="inspo-season-swatches">${swatches}</div>
      </div>
    </div>`
  ).join('');
}

function renderMakeup() {
  const tiles = getMakeupTiles(currentSeason);
  document.getElementById('inspoGrid').innerHTML = tiles.map(({ label, main, accents }) =>
    `<div class="inspo-tile">
      <div class="inspo-tile-main" style="background:${main}"></div>
      <div class="inspo-tile-accents">
        <div class="inspo-tile-accent" style="background:${accents[0]}"></div>
        <div class="inspo-tile-accent" style="background:${accents[1]}"></div>
      </div>
      <div class="inspo-tile-label">${label}</div>
    </div>`
  ).join('');
}

// ── Try again ──────────────────────────────────────
tryAgainBtn.addEventListener('click', () => {
  stopCamera();
  clearCapture();
  cameraConsent.hidden = false;
  cameraStage.hidden = true;
  hideError(step1Error);
  showStep(1);
});

// ── Save as PNG ────────────────────────────────────
saveBtn.addEventListener('click', async () => {
  const card = document.getElementById('resultCard');
  const snap = await html2canvas(card, { scale: 2, useCORS: true, backgroundColor: '#fff' });
  const link = document.createElement('a');
  link.download = `personal-color-${currentSeason.toLowerCase()}.png`;
  link.href = snap.toDataURL('image/png');
  link.click();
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
