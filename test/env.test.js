'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { applyEnvFile, parseEnvFile } = require('../lib/env.js');

test('parses simple KEY=VALUE pairs, comments and blanks', () => {
  const parsed = parseEnvFile(`
# comment
SPEEDRUN_DEBOUNCE=0

SPEEDRUN_SOUND=1
  `);
  assert.deepEqual(parsed, { SPEEDRUN_DEBOUNCE: '0', SPEEDRUN_SOUND: '1' });
});

test('strips quotes and keeps inner spaces', () => {
  const parsed = parseEnvFile(`A="a b"\nB='c d'\nC= plain value `);
  assert.deepEqual(parsed, { A: 'a b', B: 'c d', C: 'plain value' });
});

test('ignores malformed lines', () => {
  const parsed = parseEnvFile('not a pair\n=novalue\n1BAD=x\nOK=1');
  assert.deepEqual(parsed, { OK: '1' });
});

test('real environment wins over the file', () => {
  const env = { SPEEDRUN_DEBOUNCE: '5000' };
  applyEnvFile('/repo', env, () => 'SPEEDRUN_DEBOUNCE=0\nSPEEDRUN_SOUND=0\n');
  assert.equal(env.SPEEDRUN_DEBOUNCE, '5000');
  assert.equal(env.SPEEDRUN_SOUND, '0');
});

test('missing .env is not an error', () => {
  const env = {};
  assert.deepEqual(applyEnvFile('/repo', env, () => {
    throw new Error('ENOENT');
  }), {});
  assert.deepEqual(env, {});
});

test('reads the file from the given directory', () => {
  let requested = '';
  applyEnvFile('/some/project', {}, (file) => {
    requested = path.basename(file);
    return '';
  });
  assert.equal(requested, '.env');
});
