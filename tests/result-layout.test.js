import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('contains every approved semantic report section', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

  assert.match(html, /id="resultReport"/);
  for (const className of [
    'report-identity',
    'report-analysis',
    'report-palette',
    'report-hair',
    'report-makeup',
    'report-best-worst',
    'report-accessories',
    'report-disclaimer',
  ]) {
    assert.match(html, new RegExp(`class="[^"]*${className}[^"]*"`), `missing ${className}`);
  }

  for (const id of [
    'reportPortrait',
    'resultType',
    'toneValue',
    'valueValue',
    'chromaValue',
    'recommendedPalette',
    'hairColors',
    'makeupGuide',
    'bestWorstColors',
    'accessoryGuide',
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `missing ${id}`);
  }
});

test('keeps report actions outside the exported report root', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const reportEnd = html.indexOf('</article>', html.indexOf('id="resultReport"'));
  const tryAgain = html.indexOf('id="tryAgainBtn"');
  const save = html.indexOf('id="saveBtn"');

  assert.ok(reportEnd > 0, 'result report must be an article');
  assert.ok(tryAgain > reportEnd, 'Try Again must be outside the report');
  assert.ok(save > reportEnd, 'Save Result must be outside the report');
});

test('uses safe DOM rendering and a transparent high-resolution export', async () => {
  const source = await readFile(new URL('../app.js', import.meta.url), 'utf8');
  const renderStart = source.indexOf('function renderResult(data)');
  const exportStart = source.indexOf("saveBtn.addEventListener('click'");
  const renderSource = source.slice(renderStart, exportStart);
  const exportSource = source.slice(exportStart);

  assert.ok(renderStart >= 0, 'renderResult must exist');
  assert.doesNotMatch(renderSource, /\.innerHTML\s*=/);
  assert.match(renderSource, /applyResultTheme\(resultReport,\s*data\.type\)/);
  assert.match(renderSource, /reportPortrait\.src\s*=\s*currentPortraitUrl/);
  assert.match(exportSource, /reportPortrait\.decode\(\)/);
  assert.match(exportSource, /scale:\s*2/);
  assert.match(exportSource, /useCORS:\s*true/);
  assert.match(exportSource, /backgroundColor:\s*null/);
  assert.match(exportSource, /\.classList\.add\('is-exporting'\)/);
  assert.match(exportSource, /\.classList\.remove\('is-exporting'\)/);
});
