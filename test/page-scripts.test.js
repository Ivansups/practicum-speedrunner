'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { toOneLiner } = require('../lib/bridge-code.js');

const SOURCE = readFileSync(path.join(__dirname, '..', 'speedrun.js'), 'utf8');
const TEMPLATES = [...SOURCE.matchAll(/runInMain\(`([\s\S]*?)`\)/g)].map((m) => m[1]);

test('finds the page scripts injected by speedrun.js', () => {
  assert.ok(TEMPLATES.length >= 8, `only ${TEMPLATES.length} page scripts found`);
});

test('every injected page script stays valid JavaScript after flattening', () => {
  for (const template of TEMPLATES) {
    const filled = template.replace(/\$\{[^}]*\}/g, '{"type":"list"}');
    const oneLiner = toOneLiner(filled);
    assert.doesNotThrow(
      () => new vm.Script(`(${oneLiner})`),
      `invalid page script: ${oneLiner.slice(0, 120)}`,
    );
  }
});

test('every injected page script has no line breaks left', () => {
  for (const template of TEMPLATES) {
    const filled = template.replace(/\$\{[^}]*\}/g, '{"type":"list"}');
    assert.equal(toOneLiner(filled).includes('\n'), false);
  }
});
