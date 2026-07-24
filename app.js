// ── State ──────────────────────────────────────────
let currentBase64 = null;
let cameraStream = null;
let currentSeason  = 'Spring';
let currentGender  = sessionStorage.getItem('pref_gender')  || 'f';
let currentStyle   = sessionStorage.getItem('pref_style')   || 'casual';
let currentLang    = sessionStorage.getItem('pref_lang')    || 'en';
let currentPalette = [];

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
    const result = await analyzeImage(currentBase64, getSavedKey(), currentLang);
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

// ── Language selector ──────────────────────────────
const langSelect = document.getElementById('langSelect');
langSelect.value = currentLang;
langSelect.addEventListener('change', () => {
  currentLang = langSelect.value;
  sessionStorage.setItem('pref_lang', currentLang);
});

// ── Init ───────────────────────────────────────────
updateKeyStatus();
showStep(1);
