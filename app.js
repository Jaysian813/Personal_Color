// ── State ──────────────────────────────────────────
let currentBase64 = null;
let cameraStream = null;
let currentSeason = 'Spring';

// ── DOM refs ───────────────────────────────────────
const stepPanelIds = { 1: 'step1', 2: 'step2', 3: 'step3' };
const wizardStepEls = document.querySelectorAll('.wizard-step');
const wizardLineEls = document.querySelectorAll('.wizard-line');

const apiKeyToggle      = document.getElementById('apiKeyToggle');
const apiKeyBody        = document.getElementById('apiKeyBody');
const apiKeyInput       = document.getElementById('apiKeyInput');
const apiKeyStatus      = document.getElementById('apiKeyStatus');
const saveKeyBtn        = document.getElementById('saveKeyBtn');
const apiKeyError       = document.getElementById('apiKeyError');

const inputTabs         = document.querySelectorAll('.input-tab');
const uploadPanel       = document.getElementById('uploadPanel');
const cameraPanel       = document.getElementById('cameraPanel');
const fileInput         = document.getElementById('fileInput');
const uploadArea        = document.getElementById('uploadArea');
const uploadPlaceholder = document.getElementById('uploadPlaceholder');
const uploadPreview     = document.getElementById('uploadPreview');
const cameraVideo       = document.getElementById('cameraVideo');
const cameraPreview     = document.getElementById('cameraPreview');
const captureBtn        = document.getElementById('captureBtn');
const retakeBtn         = document.getElementById('retakeBtn');
const canvas            = document.getElementById('canvas');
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
function getSavedKey()      { return sessionStorage.getItem('anthropic_key') || ''; }

function updateAnalyzeBtn() {
  analyzeBtn.disabled = !currentBase64 || !getSavedKey();
}

// ── API key ────────────────────────────────────────
function updateKeyStatus() {
  apiKeyStatus.textContent = getSavedKey() ? '🔑 API Key Set ✓' : '🔑 Set API Key';
  updateAnalyzeBtn();
}

apiKeyToggle.addEventListener('click', () => {
  const isHidden = apiKeyBody.hidden;
  apiKeyBody.hidden = !isHidden;
  if (isHidden) { apiKeyInput.value = getSavedKey(); apiKeyInput.focus(); }
});

saveKeyBtn.addEventListener('click', () => {
  const key = apiKeyInput.value.trim();
  if (!key.startsWith('sk-ant-')) {
    showError(apiKeyError, 'Key should start with sk-ant-'); return;
  }
  sessionStorage.setItem('anthropic_key', key);
  apiKeyBody.hidden = true;
  hideError(apiKeyError);
  updateKeyStatus();
});

// ── Input tabs ─────────────────────────────────────
inputTabs.forEach(tab => tab.addEventListener('click', () => {
  inputTabs.forEach(t => t.classList.remove('active'));
  tab.classList.add('active');
  const which = tab.dataset.tab;
  uploadPanel.hidden = which !== 'upload';
  cameraPanel.hidden = which !== 'camera';
  if (which === 'camera') startCamera();
  else stopCamera();
}));

// ── Upload ─────────────────────────────────────────
function encodeToCanvas(source) {
  const MAX = 1024;
  let w = source.naturalWidth || source.videoWidth;
  let h = source.naturalHeight || source.videoHeight;
  if (w > MAX) { h = Math.round(h * MAX / w); w = MAX; }
  if (h > MAX) { w = Math.round(w * MAX / h); h = MAX; }
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d').drawImage(source, 0, 0, w, h);
  currentBase64 = canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
  updateAnalyzeBtn();
}

fileInput.addEventListener('change', () => {
  const file = fileInput.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    const img = new Image();
    img.onload = () => {
      uploadPreview.src = e.target.result;
      uploadPreview.hidden = false;
      uploadPlaceholder.hidden = true;
      encodeToCanvas(img);
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
});

uploadArea.addEventListener('dragover', e => e.preventDefault());
uploadArea.addEventListener('drop', e => {
  e.preventDefault();
  const file = e.dataTransfer.files[0];
  if (file?.type.startsWith('image/')) {
    const dt = new DataTransfer();
    dt.items.add(file);
    fileInput.files = dt.files;
    fileInput.dispatchEvent(new Event('change'));
  }
});

// ── Camera ─────────────────────────────────────────
async function startCamera() {
  try {
    cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
    cameraVideo.srcObject = cameraStream;
    cameraVideo.hidden = false;
    cameraPreview.hidden = true;
    captureBtn.hidden = false;
    retakeBtn.hidden = true;
    currentBase64 = null;
    updateAnalyzeBtn();
  } catch {
    showError(step1Error, 'Camera access denied — use the Upload tab instead.');
  }
}

function stopCamera() {
  if (cameraStream) { cameraStream.getTracks().forEach(t => t.stop()); cameraStream = null; }
}

captureBtn.addEventListener('click', () => {
  encodeToCanvas(cameraVideo);
  cameraPreview.src = canvas.toDataURL('image/jpeg', 0.85);
  cameraPreview.hidden = false;
  cameraVideo.hidden = true;
  captureBtn.hidden = true;
  retakeBtn.hidden = false;
  stopCamera();
});

retakeBtn.addEventListener('click', () => {
  currentBase64 = null;
  updateAnalyzeBtn();
  startCamera();
});

// ── Analyze ────────────────────────────────────────
analyzeBtn.addEventListener('click', async () => {
  hideError(step1Error);
  showStep(2);
  try {
    const result = await analyzeImage(currentBase64, getSavedKey());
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

  loadInspoImages(data.season, 'outfits');
  inspoTabs.forEach(t => {
    t.classList.toggle('active', t.dataset.inspo === 'outfits');
    t.onclick = () => {
      inspoTabs.forEach(x => x.classList.remove('active'));
      t.classList.add('active');
      loadInspoImages(data.season, t.dataset.inspo);
    };
  });
}

function loadInspoImages(season, tab) {
  const urls = getInspirationImages(season, tab);
  document.getElementById('inspoGrid').innerHTML = urls.map(url =>
    `<div class="inspo-item"><img class="inspo-img" src="${url}" alt="${season} ${tab}" loading="lazy"></div>`
  ).join('');
}

// ── Try again ──────────────────────────────────────
tryAgainBtn.addEventListener('click', () => {
  stopCamera();
  currentBase64 = null;
  uploadPreview.src = '';
  uploadPreview.hidden = true;
  uploadPlaceholder.hidden = false;
  fileInput.value = '';
  cameraPreview.hidden = true;
  hideError(step1Error);
  updateAnalyzeBtn();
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

// ── Init ───────────────────────────────────────────
updateKeyStatus();
showStep(1);
