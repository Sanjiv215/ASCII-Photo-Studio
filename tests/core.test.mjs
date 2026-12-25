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
