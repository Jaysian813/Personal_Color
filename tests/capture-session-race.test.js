import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { URL as NodeURL } from 'node:url';

let appImportSequence = 0;

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

class FakeClassList {
  values = new Set();

  add(...names) {
    names.forEach(name => this.values.add(name));
  }

  remove(...names) {
    names.forEach(name => this.values.delete(name));
  }

  toggle(name, force) {
    const enabled = force === undefined ? !this.values.has(name) : force;
    if (enabled) this.values.add(name);
    else this.values.delete(name);
    return enabled;
  }
}

class FakeElement {
  constructor() {
    this.listeners = new Map();
    this.classList = new FakeClassList();
    this.style = { setProperty: () => {} };
    this.hidden = false;
    this.disabled = false;
    this.textContent = '';
    this.alt = '';
    this.srcObject = null;
    this.readyState = 2;
    this.videoWidth = 100;
    this.videoHeight = 100;
  }

  addEventListener(type, listener) {
    this.listeners.set(type, listener);
  }

  dispatch(type) {
    return this.listeners.get(type)?.({ type });
  }

  removeAttribute(name) {
    delete this[name];
  }

  querySelector() {
    return new FakeElement();
  }

  append() {}
  replaceChildren() {}
  focus() {}
  click() {}
  async play() {}
  async decode() {}
}

function neutralFrame(width = 100, height = 100) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < data.length; index += 4) {
    data[index] = 210;
    data[index + 1] = 210;
    data[index + 2] = 210;
    data[index + 3] = 255;
  }
  return { data, width, height };
}

class FakeCanvas extends FakeElement {
  constructor(toBlob) {
    super();
    this.width = 0;
    this.height = 0;
    this.context = {
      drawImage: () => {},
      getImageData: () => neutralFrame(),
      putImageData: () => {},
    };
    this.toBlobImpl = toBlob;
  }

  getContext() {
    return this.context;
  }

  toDataURL() {
    return 'data:image/jpeg;base64,Y2FsaWJyYXRlZA==';
  }

  toBlob(callback) {
    this.toBlobImpl(callback);
  }
}

function installGlobal(name, value, restorers) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, {
    configurable: true,
    writable: true,
    value,
  });
  restorers.push(() => {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  });
}

async function loadApp({
  getUserMedia,
  createFaceDetector,
  analyzeImage = async () => {
    throw new Error('Unexpected analysis request');
  },
  toBlob = callback => callback(new Blob(['jpeg'], { type: 'image/jpeg' })),
}) {
  const restorers = [];
  const elements = new Map();
  const windowListeners = new Map();
  const animationFrames = new Map();
  const createdUrls = [];
  const revokedUrls = [];
  let nextFrameId = 1;

  const getElement = id => {
    if (!elements.has(id)) {
      elements.set(id, id === 'canvas' ? new FakeCanvas(toBlob) : new FakeElement());
    }
    return elements.get(id);
  };

  const document = {
    getElementById: getElement,
    querySelectorAll: selector => (
      selector === '.wizard-step'
        ? [new FakeElement(), new FakeElement(), new FakeElement()]
        : [new FakeElement(), new FakeElement()]
    ),
    createElement: tagName => (
      tagName === 'canvas' ? new FakeCanvas(callback => callback(null)) : new FakeElement()
    ),
  };

  installGlobal('document', document, restorers);
  installGlobal('window', {
    addEventListener(type, listener) {
      windowListeners.set(type, listener);
    },
  }, restorers);
  installGlobal('navigator', { mediaDevices: { getUserMedia } }, restorers);
  installGlobal('sessionStorage', {
    getItem: () => null,
    setItem: () => {},
  }, restorers);
  installGlobal('HTMLMediaElement', { HAVE_CURRENT_DATA: 2 }, restorers);
  installGlobal('ImageData', class {
    constructor(data, width, height) {
      this.data = data;
      this.width = width;
      this.height = height;
    }
  }, restorers);
  installGlobal('requestAnimationFrame', callback => {
    const id = nextFrameId++;
    animationFrames.set(id, callback);
    return id;
  }, restorers);
  installGlobal('cancelAnimationFrame', id => {
    animationFrames.delete(id);
  }, restorers);
  installGlobal('URL', {
    createObjectURL(blob) {
      createdUrls.push(blob);
      return `blob:test-${createdUrls.length}`;
    },
    revokeObjectURL(url) {
      revokedUrls.push(url);
    },
  }, restorers);
  installGlobal('__testCreateFaceDetector', createFaceDetector, restorers);
  installGlobal('__testAnalyzeImage', analyzeImage, restorers);

  const appUrl = new NodeURL('../app.js', import.meta.url);
  let source = await readFile(appUrl, 'utf8');
  const replacements = new Map([
    ['./camera-calibration.js', new NodeURL('../camera-calibration.js', import.meta.url).href],
    ['./capture-readiness.js', new NodeURL('../capture-readiness.js', import.meta.url).href],
    [
      './api.js',
      `data:text/javascript,${encodeURIComponent(
        'export const analyzeImage = (...args) => globalThis.__testAnalyzeImage(...args);',
      )}`,
    ],
    ['./result-themes.js', new NodeURL('../result-themes.js', import.meta.url).href],
    [
      './face-detector.js',
      `data:text/javascript,${encodeURIComponent(
        'export const createFaceDetector = (...args) => globalThis.__testCreateFaceDetector(...args);',
      )}`,
    ],
  ]);

  for (const [specifier, replacement] of replacements) {
    source = source.replace(`'${specifier}'`, `'${replacement}'`);
  }
  source += `\n// test import ${appImportSequence++}`;
  await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

  return {
    elements,
    createdUrls,
    revokedUrls,
    dispatchPagehide: () => windowListeners.get('pagehide')({ type: 'pagehide' }),
    runNextFrame(now) {
      const entry = animationFrames.entries().next().value;
      assert.ok(entry, 'expected a queued animation frame');
      const [id, callback] = entry;
      animationFrames.delete(id);
      callback(now);
    },
    pendingFrameCount: () => animationFrames.size,
    restore() {
      restorers.reverse().forEach(restore => restore());
    },
  };
}

function validAnalysisResult() {
  return {
    type: 'Light Summer',
    korean_name: 'Light Summer',
    season: 'Summer',
    tone: 'Cool',
    value: 'Light',
    chroma: 'Soft',
    description: 'Soft, cool and light.',
    tags: ['soft'],
    recommended_colors: [{ name: 'Powder Blue', hex: '#B9CCE5' }],
    avoid_colors: [{ name: 'Orange', hex: '#D95F36' }],
    makeup: { foundation: 'Cool beige', eye: 'Taupe', blush: 'Rose', lip: 'Berry' },
    hair_colors: [{ name: 'Ash Brown', hex: '#584B45' }],
    accessories: { metals: ['Silver'], guidance: 'Choose a cool shine.' },
  };
}

async function capturePortrait(app) {
  await app.elements.get('startCameraBtn').dispatch('click');
  app.runNextFrame(0);
  app.runNextFrame(1000);
  app.runNextFrame(1750);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(app.elements.get('analyzeBtn').disabled, false);
}

test('pagehide stops a getUserMedia result that resolves after capture reset', async t => {
  const media = deferred();
  let detectorCreates = 0;
  let trackStopped = false;
  const stream = {
    getTracks: () => [{ stop: () => { trackStopped = true; } }],
  };
  const app = await loadApp({
    getUserMedia: () => media.promise,
    createFaceDetector: async () => {
      detectorCreates += 1;
      return { close: () => {}, detect: () => [] };
    },
  });
  t.after(() => app.restore());

  const start = app.elements.get('startCameraBtn').dispatch('click');
  app.dispatchPagehide();
  media.resolve(stream);
  await start;

  assert.equal(trackStopped, true);
  assert.equal(detectorCreates, 0);
  assert.equal(app.elements.get('cameraVideo').srcObject, null);
  assert.equal(app.pendingFrameCount(), 0);
  assert.equal(app.elements.get('cameraConsent').hidden, false);
});

test('pagehide closes a detector that resolves after capture reset', async t => {
  const detectorResult = deferred();
  let detectorRequested = false;
  let detectorClosed = false;
  let trackStopped = false;
  const stream = {
    getTracks: () => [{ stop: () => { trackStopped = true; } }],
  };
  const app = await loadApp({
    getUserMedia: async () => stream,
    createFaceDetector: () => {
      detectorRequested = true;
      return detectorResult.promise;
    },
  });
  t.after(() => app.restore());

  const start = app.elements.get('startCameraBtn').dispatch('click');
  while (!detectorRequested) {
    await Promise.resolve();
  }
  app.dispatchPagehide();
  detectorResult.resolve({
    close: () => { detectorClosed = true; },
    detect: () => [],
  });
  await start;

  assert.equal(trackStopped, true);
  assert.equal(detectorClosed, true);
  assert.equal(app.elements.get('cameraVideo').srcObject, null);
  assert.equal(app.pendingFrameCount(), 0);
});

test('pagehide prevents a pending canvas blob from restoring the cleared portrait', async t => {
  const blobResult = deferred();
  let blobRequested = false;
  const stream = {
    getTracks: () => [{ stop: () => {} }],
  };
  const detector = {
    close: () => {},
    detect: () => [{
      x: 0.2,
      y: 0.15,
      width: 0.3,
      height: 0.45,
      confidence: 0.9,
    }],
  };
  const app = await loadApp({
    getUserMedia: async () => stream,
    createFaceDetector: async () => detector,
    toBlob(callback) {
      blobRequested = true;
      void blobResult.promise.then(callback);
    },
  });
  t.after(() => app.restore());

  await app.elements.get('startCameraBtn').dispatch('click');
  app.runNextFrame(0);
  app.runNextFrame(1000);
  app.runNextFrame(1750);
  assert.equal(blobRequested, true);

  app.dispatchPagehide();
  blobResult.resolve(new Blob(['jpeg'], { type: 'image/jpeg' }));
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(app.elements.get('analyzeBtn').disabled, true);
  assert.equal(app.elements.get('cameraVideo').poster, undefined);
  assert.equal(app.elements.get('reportPortrait').src, undefined);
  assert.equal(app.elements.get('retakeBtn').hidden, true);
  assert.equal(app.createdUrls.length, 0);
});

test('retake aborts analysis and ignores its stale success', async t => {
  const analysis = deferred();
  const secondCamera = deferred();
  let cameraRequests = 0;
  let analysisSignal;
  const detector = {
    close: () => {},
    detect: () => [{
      x: 0.2,
      y: 0.15,
      width: 0.3,
      height: 0.45,
      confidence: 0.9,
    }],
  };
  const app = await loadApp({
    getUserMedia: () => {
      cameraRequests += 1;
      return cameraRequests === 1
        ? Promise.resolve({ getTracks: () => [{ stop: () => {} }] })
        : secondCamera.promise;
    },
    createFaceDetector: async () => detector,
    analyzeImage: (_image, _language, options) => {
      analysisSignal = options.signal;
      return analysis.promise;
    },
  });
  t.after(() => app.restore());

  await capturePortrait(app);
  const pendingAnalysis = app.elements.get('analyzeBtn').dispatch('click');
  assert.equal(analysisSignal.aborted, false);

  app.elements.get('retakeBtn').dispatch('click');
  assert.equal(analysisSignal.aborted, true);

  analysis.resolve(validAnalysisResult());
  await pendingAnalysis;

  assert.equal(app.elements.get('step1').hidden, false);
  assert.equal(app.elements.get('step3').hidden, true);
  assert.equal(app.elements.get('reportPortrait').src, undefined);
  assert.equal(app.elements.get('step1Error').hidden, true);
});

test('pagehide aborts analysis and ignores its stale rejection', async t => {
  const analysis = deferred();
  let analysisSignal;
  const detector = {
    close: () => {},
    detect: () => [{
      x: 0.2,
      y: 0.15,
      width: 0.3,
      height: 0.45,
      confidence: 0.9,
    }],
  };
  const app = await loadApp({
    getUserMedia: async () => ({ getTracks: () => [{ stop: () => {} }] }),
    createFaceDetector: async () => detector,
    analyzeImage: (_image, _language, options) => {
      analysisSignal = options.signal;
      return analysis.promise;
    },
  });
  t.after(() => app.restore());

  await capturePortrait(app);
  const pendingAnalysis = app.elements.get('analyzeBtn').dispatch('click');
  app.dispatchPagehide();
  assert.equal(analysisSignal.aborted, true);

  analysis.reject(new Error('stale analysis failure'));
  await pendingAnalysis;

  assert.equal(app.elements.get('step1').hidden, false);
  assert.equal(app.elements.get('step3').hidden, true);
  assert.equal(app.elements.get('reportPortrait').src, undefined);
  assert.equal(app.elements.get('step1Error').hidden, true);
});

test('pagehide clears a rendered report and restores the first wizard step', async t => {
  const detector = {
    close: () => {},
    detect: () => [{
      x: 0.2,
      y: 0.15,
      width: 0.3,
      height: 0.45,
      confidence: 0.9,
    }],
  };
  const app = await loadApp({
    getUserMedia: async () => ({ getTracks: () => [{ stop: () => {} }] }),
    createFaceDetector: async () => detector,
    analyzeImage: async () => validAnalysisResult(),
  });
  t.after(() => app.restore());

  await capturePortrait(app);
  await app.elements.get('analyzeBtn').dispatch('click');
  assert.equal(app.elements.get('step3').hidden, false);

  app.dispatchPagehide();

  assert.equal(app.elements.get('step1').hidden, false);
  assert.equal(app.elements.get('step3').hidden, true);
  assert.equal(app.elements.get('reportPortrait').src, undefined);
  assert.equal(app.elements.get('resultType').textContent, '');
});
