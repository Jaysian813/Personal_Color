import test from 'node:test';
import assert from 'node:assert/strict';
import { PERSONAL_COLOR_TYPES } from '../server/analysis-contract.js';
import { SUBTYPE_THEMES, getResultTheme, applyResultTheme } from '../result-themes.js';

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

test('applies selected subtype tokens as report root custom properties', () => {
  const values = new Map();
  const element = {
    style: {
      setProperty(name, value) {
        values.set(name, value);
      },
    },
  };

  applyResultTheme(element, 'True Winter');

  assert.deepEqual([...values.entries()], [
    ['--report-page', '#F6F7FA'],
    ['--report-panel', '#DEE2EA'],
    ['--report-text', '#292E3B'],
    ['--report-muted', '#586575'],
    ['--report-accent', '#3D5B91'],
    ['--report-border', '#BFC7D3'],
    ['--report-emphasis', '#EBEFF4'],
  ]);
});
