import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const script = html.match(/<script>([\s\S]+?)<\/script>/i)?.[1];
assert.ok(script, 'Standalone app must contain its inline JavaScript');

// Exercise the actual application routines without booting the canvas UI.
// Keeping these tests dependency-free preserves the single-file application.
function routine(name) {
  const prefix = new RegExp('^  (?:async )?function ' + name + '\\(', 'm');
  const start = script.search(prefix);
  assert.notEqual(start, -1, 'Missing routine: ' + name);
  const body = script.slice(start);
  const end = body.indexOf('\n  }');
  assert.notEqual(end, -1, 'Unterminated routine: ' + name);
  return body.slice(0, end + 4);
}
function constant(name) {
  const marker = '  const ' + name + ' = ';
  const start = script.indexOf(marker);
  assert.notEqual(start, -1);
  const end = script.indexOf(';\n', start);
  assert.notEqual(end, -1);
  return script.slice(start, end + 1);
}
// RAMPS contains a semicolon inside one string but not before a newline.
const state = {};
const sampleCanvas = {};
let pixelData;
const sampleCtx = {
  clearRect() {},
  drawImage() {},
  getImageData() { return { data: pixelData }; },
};
const context = vm.createContext({
  state, sampleCanvas, sampleCtx, Uint8Array, Uint8ClampedArray, Float32Array
});
const names = ['getActiveRamp', 'adjustLuminance', 'computeCropRect', 'detectImageMime',
  'decodeImageFile', 'safeBaseName', 'buildAsciiGrid'];
vm.runInContext([
  constant('RAMPS'), constant('PRESETS'), constant('MAX_FILE_BYTES'),
  ...names.map(routine),
].join('\n'), context);
const { getActiveRamp, adjustLuminance, computeCropRect, detectImageMime,
  decodeImageFile, safeBaseName, buildAsciiGrid } = context;
const signature = (...bytes) => Uint8Array.from([...bytes, ...Array(Math.max(0, 12 - bytes.length)).fill(0)]);

test('inline app script parses', () => assert.doesNotThrow(() => new vm.Script(script)));
test('standalone CSP blocks outbound requests and remote dependencies', () => {
  const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/i)?.[1];
  assert.ok(csp, 'CSP meta tag is required');
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /connect-src 'none'/);
  assert.match(csp, /form-action 'none'/);
  assert.doesNotMatch(html, /<(?:script|link|img|video|audio)\b[^>]*(?:src|href)=["'](?:https?:)?\/\//i);
});
test('application element IDs are unique and all getElementById references resolve', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(x => x[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const [, id] of script.matchAll(/getElementById\('([^']+)'\)/g)) {
    assert.ok(ids.includes(id), 'Missing element #' + id);
  }
});
test('neutral luminance and mathematical inversion agree', () => {
  for (const lum of [0, .1, .5, .9, 1]) {
    assert.ok(Math.abs(adjustLuminance(lum, 0, 0, false) - lum) < 1e-10);
    assert.ok(Math.abs(adjustLuminance(lum, 0, 0, true) - (1 - lum)) < 1e-10);
  }
});
test('brightness and contrast clamp extreme values', () => {
  assert.equal(adjustLuminance(1, 100, 100, false), 1);
  assert.equal(adjustLuminance(0, -100, 100, false), 0);
  assert.equal(adjustLuminance(1, 100, 100, true), 0);
});
test('full crop at 1x retains the original image', () => {
  assert.deepEqual({ ...computeCropRect(800, 600, 'full', 1, .5, .5) },
    { x: 0, y: 0, w: 800, h: 600 });
});
test('landscape square crop centers composition and preserves ratio', () => {
  assert.deepEqual({ ...computeCropRect(800, 600, 'square', 1, .5, .5) },
    { x: 100, y: 0, w: 600, h: 600 });
});
test('portrait source can produce a bounded eye-band crop', () => {
  const rect = computeCropRect(500, 900, 'eyeband', 1, .5, .5);
  assert.ok(Math.abs(rect.w / rect.h - 2.35) < 1e-9);
  assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.w <= 500 && rect.y + rect.h <= 900);
});
test('zoom and pan are clamped at control boundaries', () => {
  const rect = computeCropRect(800, 600, 'full', 8, -1, 2);
  assert.deepEqual({ ...rect }, { x: 0, y: 450, w: 200, h: 150 });
});
test('PNG, JPEG and WebP signatures are identified', () => {
  assert.equal(detectImageMime(signature(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10)), 'image/png');
  assert.equal(detectImageMime(signature(0xff, 0xd8, 0xff)), 'image/jpeg');
  assert.equal(detectImageMime(Uint8Array.from([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80])), 'image/webp');
});
test('short or unsupported image headers fail validation', () => {
  assert.equal(detectImageMime(Uint8Array.of(0xff, 0xd8, 0xff)), null);
  assert.equal(detectImageMime(signature(71, 73, 70, 56)), null);
  assert.equal(detectImageMime(signature(82, 73, 70, 70)), null);
});
test('missing, empty, oversize and invalid input reject before decoding', async () => {
  await assert.rejects(decodeImageFile(null), /No file selected/);
  await assert.rejects(decodeImageFile({ size: 0 }), /empty/);
  await assert.rejects(decodeImageFile({ size: 20 * 1024 * 1024 + 1 }), /Maximum supported size/);
  await assert.rejects(decodeImageFile(new Blob([new Uint8Array(16)])), /Unsupported or invalid file/);
});
test('custom glyph ramp falls back when too short and keeps Unicode code points whole', () => {
  state.rampKey = 'custom';
  state.customRamp = 'x';
  assert.equal(Array.from(getActiveRamp()).join(''), ' .:-=+*#%@');
  state.customRamp = '░█😀';
  assert.deepEqual(Array.from(getActiveRamp()), ['░', '█', '😀']);
});
test('generated download names are bounded and sanitized', () => {
  state.sourceName = '../../my photo?.png';
  assert.equal(safeBaseName(), 'my-photo');
  state.sourceName = '☀️.png';
  assert.equal(safeBaseName(), 'ascii-art');
  state.sourceName = 'x'.repeat(100) + '.png';
  assert.equal(safeBaseName().length, 48);
});
test('ASCII grid samples black, white and transparent pixels deterministically', () => {
  Object.assign(state, {
    sourceCanvas: { width: 200, height: 60 }, preset: 'full', zoom: 1,
    panX: .5, panY: .5, cols: 20, cellAspect: 1,
    brightness: 0, contrast: 0, invert: false, rampKey: 'binary'
  });
  // 20 columns x 6 rows; transparent white is composited to black.
  pixelData = new Uint8ClampedArray(20 * 6 * 4);
  for (let i = 0; i < 20 * 6; i++) {
    pixelData.set(i % 3 === 0 ? [0,0,0,255] : i % 3 === 1 ? [255,255,255,255] : [255,255,255,0], i * 4);
  }
  const result = buildAsciiGrid();
  assert.equal(result.cols, 20);
  assert.equal(result.rows, 6);
  assert.equal(result.lines.length, 6);
  assert.equal(result.lines[0].slice(0, 3), ' 1 ');
  assert.deepEqual(Array.from(result.rgb.slice(0, 9)), [0,0,0,255,255,255,0,0,0]);
  assert.equal(buildAsciiGrid().text, result.text);
});

function bootStudio(overrides = {}) {
  const winListeners = {};
  const docListeners = {};
  const elements = new Map();
  const noop = () => {};
  const makeCtx = () => new Proxy({
    measureText: () => ({ width: 8 }),
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    getImageData: (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  }, { get: (t, k) => (k in t ? t[k] : noop) });
  const makeEl = (tag = 'DIV') => {
    const classes = new Set();
    const listeners = {};
    return {
      tagName: tag, value: '', textContent: '', disabled: false,
      width: 100, height: 100, style: {}, focused: false,
      parentElement: { clientWidth: 800, clientHeight: 600 },
      classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), toggle: (c, f) => f ? classes.add(c) : classes.delete(c), contains: (c) => classes.has(c) },
      addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
      trigger: (type, ev = {}) => { for (const fn of listeners[type] || []) fn(ev); },
      setAttribute: noop, getAttribute: () => null,
      focus() { this.focused = true; },
      getContext: () => makeCtx(),
      captureStream: () => ({ getTracks: () => [{ stop: noop }] }),
      toBlob: (cb) => cb(new Blob(['png'], { type: 'image/png' })),
      requestFullscreen: () => Promise.resolve(),
      getBoundingClientRect: () => ({ width: 200, height: 120 }),
      remove: noop, click: noop, select: noop,
    };
  };
  let nextRaf = 1;
  const activeRafs = new Set();
  const doc = {
    hidden: false,
    fullscreenElement: null,
    documentElement: { style: { setProperty: noop } },
    body: { appendChild: noop },
    getElementById: (id) => { if (!elements.has(id)) elements.set(id, makeEl()); return elements.get(id); },
    createElement: (tag) => makeEl(tag.toUpperCase()),
    querySelectorAll: () => [],
    addEventListener: (type, fn) => { (docListeners[type] ||= []).push(fn); },
    exitFullscreen: () => Promise.resolve(),
  };
  const win = {
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 800,
    matchMedia: () => ({ matches: false, addEventListener: noop }),
    addEventListener: (type, fn) => { (winListeners[type] ||= []).push(fn); },
  };
  const ctx = vm.createContext({
    window: win, document: doc, navigator: {},
    getComputedStyle: () => ({ getPropertyValue: () => 'monospace' }),
    requestAnimationFrame: () => { const id = nextRaf++; activeRafs.add(id); return id; },
    cancelAnimationFrame: (id) => { activeRafs.delete(id); },
    setTimeout, clearTimeout, Blob, URL: { createObjectURL: () => 'blob:test', revokeObjectURL: noop },
    Uint8Array, Uint8ClampedArray, Float32Array, Error, Promise,
    ...overrides,
  });
  vm.runInContext(script, ctx);
  return { ctx, doc, elements, winListeners, docListeners, activeRafs };
}

test('async image import race ignores stale decode results and stale errors', async () => {
  const errorEl = [];
  const loaded = [];
  let token = 0;
  let settleFirst, rejectSecond;
  const state = { sourceName: 'initial' };
  const loadSource = (_c, name) => { token++; state.sourceName = name; loaded.push(name); };
  const showError = (msg) => errorEl.push(msg);
  const showFeedback = noop;
  function noop() {}
  const decodeImageFile = (file) => file.id === 1
    ? new Promise((r) => { settleFirst = r; })
    : new Promise((_r, rej) => { rejectSecond = rej; });
  const ctx = vm.createContext({
    state, loadSource, showError, showFeedback, decodeImageFile,
    importToken: token, Error,
  });
  // Use the real handleFile and loadSource from index.html
  vm.runInContext([
    'let importToken = 0;',
    routine('loadSource').replace('clearError();\n    syncControls();\n    recomputeAndRender();', 'loaded.push(name);'),
    routine('handleFile'),
  ].join('\n'), Object.assign(ctx, { loaded, clearError: noop, syncControls: noop, recomputeAndRender: noop }));

  const p1 = ctx.handleFile({ id: 1 });
  const p2 = ctx.handleFile({ id: 2 });
  // Supersede both with a synchronous sample load
  ctx.loadSource({}, 'synthetic-optic-study', 100, 100);
  settleFirst({ canvas: {}, name: 'slow-old.png', origW: 10, origH: 10 });
  rejectSecond(new Error('stale decode failure'));
  await Promise.all([p1, p2]);

  assert.equal(state.sourceName, 'synthetic-optic-study');
  assert.deepEqual(loaded, ['synthetic-optic-study']);
  assert.deepEqual(errorEl, []);
});

test('Space shortcut does not hijack focused buttons and fullscreen exit restores focus', () => {
  const { elements, winListeners, docListeners, doc } = bootStudio();
  const btnPlay = elements.get('btn-play');
  const btnFilm = elements.get('btn-film');
  assert.equal(btnPlay.getAttribute ? undefined : undefined, undefined);

  // Space on a button must not preventDefault or toggle playback
  let prevented = false;
  const beforeText = btnPlay.textContent;
  for (const fn of winListeners.keydown) {
    fn({ key: ' ', target: { tagName: 'BUTTON', getAttribute: () => null }, preventDefault: () => { prevented = true; } });
  }
  assert.equal(prevented, false);
  assert.equal(btnPlay.textContent, beforeText);

  // Space on body toggles playback
  for (const fn of winListeners.keydown) {
    fn({ key: ' ', target: { tagName: 'BODY', getAttribute: () => null }, preventDefault: () => { prevented = true; } });
  }
  assert.equal(prevented, true);

  // Enter film mode then simulate native fullscreen exit
  for (const fn of winListeners.keydown) {
    fn({ key: 'f', target: { tagName: 'BODY', getAttribute: () => null }, preventDefault: () => {} });
  }
  btnFilm.focused = false;
  doc.fullscreenElement = null;
  for (const fn of docListeners.fullscreenchange) fn();
  assert.equal(btnFilm.focused, true);
});

test('visibilitychange pauses and resumes animation loop cleanly', () => {
  const { doc, docListeners, activeRafs } = bootStudio();
  assert.ok(activeRafs.size > 0, 'animation starts active on boot');
  doc.hidden = true;
  for (const fn of docListeners.visibilitychange) fn();
  assert.equal(activeRafs.size, 0, 'animation pauses when tab is hidden');
  doc.hidden = false;
  for (const fn of docListeners.visibilitychange) fn();
  assert.ok(activeRafs.size > 0, 'animation resumes when tab becomes visible');
});

test('video recorder error, empty-chunk stop, and PNG export failure recover cleanly', () => {
  let stoppedTracks = 0;
  let recorderInstance = null;
  class MockMediaRecorder {
    static isTypeSupported() { return true; }
    constructor() { this.state = 'inactive'; recorderInstance = this; }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; if (this.onstop) this.onstop(); }
  }
  const { elements, doc } = bootStudio({
    MediaRecorder: MockMediaRecorder,
  });
  elements.get('ascii-canvas').captureStream = () => ({
    getTracks: () => [{ stop: () => { stoppedTracks++; } }],
  });
  const btnVideo = elements.get('btn-video');
  const btnPng = elements.get('btn-png');
  const feedback = elements.get('export-feedback');

  // 1. Recorder error mid-recording cleans up state and reports error
  btnVideo.trigger('click');
  assert.ok(recorderInstance);
  assert.equal(btnVideo.textContent, 'Stop recording…');
  recorderInstance.onerror();
  assert.equal(stoppedTracks, 1);
  assert.match(btnVideo.textContent, /^Record loop/);
  assert.equal(feedback.textContent, 'Video recording failed in this browser.');
  assert.equal(feedback.classList.contains('error'), true);

  // 2. Empty-chunk stop reports recoverable feedback
  btnVideo.trigger('click');
  recorderInstance.stop();
  assert.equal(stoppedTracks, 2);
  assert.equal(feedback.textContent, 'No video frames captured.');
  assert.equal(feedback.classList.contains('error'), true);

  // 3. PNG export error does not throw and surfaces feedback
  const origCreate = doc.createElement;
  doc.createElement = (tag) => {
    const el = origCreate(tag);
    if (tag.toUpperCase() === 'CANVAS') {
      el.toBlob = () => { throw new Error('canvas tainted'); };
    }
    return el;
  };
  assert.doesNotThrow(() => btnPng.trigger('click'));
  assert.equal(feedback.textContent, 'PNG export failed.');
  assert.equal(feedback.classList.contains('error'), true);
});

test('failed recording startup releases capture tracks and restores playback', () => {
  let stoppedTracks = 0;
  class MockMediaRecorder {
    static isTypeSupported() { return true; }
    constructor() { this.state = 'inactive'; }
    start() { throw new Error('start failed'); }
  }
  const { elements, activeRafs } = bootStudio({ MediaRecorder: MockMediaRecorder });
  const canvas = elements.get('ascii-canvas');
  canvas.captureStream = () => ({ getTracks: () => [{ stop() { stoppedTracks++; } }] });
  const play = elements.get('btn-play');
  const record = elements.get('btn-video');
  play.trigger('click');
  assert.equal(play.textContent, 'Play');
  record.trigger('click');
  assert.equal(stoppedTracks, 1);
  assert.equal(activeRafs.size, 0);
  assert.equal(play.textContent, 'Play');
  assert.match(record.textContent, /^Record loop/);
  assert.match(elements.get('export-feedback').textContent, /Could not start/);
});

test('PNG download keeps the original source name while asynchronous encoding runs', () => {
  let complete, savedName;
  const mockState = {
    grid: { cols: 10, rows: 10 }, cellAspect: 1, progress: 1, animMode: 'static',
    sourceName: 'photo-one.jpg'
  };
  const sandbox = vm.createContext({
    state: mockState,
    document: { createElement: () => ({ toBlob: (cb) => { complete = cb; } }) },
    renderAsciiToCanvas() {},
    downloadBlob(_blob, filename) { savedName = filename; },
    showFeedback() {},
  });
  vm.runInContext(routine('safeBaseName') + '\n' + routine('downloadPng'), sandbox);
  sandbox.downloadPng();
  mockState.sourceName = 'photo-two.jpg';
  complete(new Blob(['png']));
  assert.equal(savedName, 'photo-one.png');
});

test('clipboard fallback cleans up and reports blocked copies even when execCommand throws', async () => {
  let removed = false, focused = false, feedback;
  const sandbox = vm.createContext({
    state: { grid: { text: 'ASCII', cols: 5, rows: 1 } },
    navigator: { clipboard: { writeText: async () => { throw Error('denied'); } } },
    document: {
      activeElement: { focus() { focused = true; } },
      createElement: () => ({
        style: {}, setAttribute() {}, select() {}, remove() { removed = true; }
      }),
      body: { appendChild() {} },
      execCommand() { throw Error('unsupported'); }
    },
    showFeedback: (msg, error) => { feedback = { msg, error }; },
  });
  vm.runInContext(routine('copyAsciiText'), sandbox);
  await sandbox.copyAsciiText();
  assert.equal(removed, true);
  assert.equal(focused, true);
  assert.deepEqual(feedback, { msg: 'Copy blocked by browser. Use Download .txt.', error: true });
});
