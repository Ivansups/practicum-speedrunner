'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { parseArgs, usage, DEFAULTS } = require('../lib/cli.js');

test('returns defaults for an empty argv', () => {
  const opts = parseArgs([]);
  assert.deepEqual(opts, DEFAULTS);
});

test('parses --help and -h', () => {
  assert.equal(parseArgs(['--help']).help, true);
  assert.equal(parseArgs(['-h']).help, true);
  assert.match(usage(), /--inspect/);
});

test('parses --inspect and --no-sound', () => {
  const opts = parseArgs(['--inspect', '--no-sound']);
  assert.equal(opts.inspect, true);
  assert.equal(opts.sound, false);
});

test('parses numeric limits', () => {
  const opts = parseArgs(['--max-steps=50', '--idle-limit=3']);
  assert.equal(opts.maxSteps, 50);
  assert.equal(opts.idleLimit, 3);
});

test('parses a debounce range and a single value', () => {
  const range = parseArgs(['--debounce=1000-2000']);
  assert.equal(range.debounceMinMs, 1000);
  assert.equal(range.debounceMaxMs, 2000);

  const single = parseArgs(['--debounce=0']);
  assert.equal(single.debounceMinMs, 0);
  assert.equal(single.debounceMaxMs, 0);
});

test('parses --url', () => {
  const opts = parseArgs(['--url=https://practicum.yandex.ru/courses/1']);
  assert.equal(opts.url, 'https://practicum.yandex.ru/courses/1');
});

test('rejects a debounce range where min exceeds max', () => {
  assert.throws(() => parseArgs(['--debounce=5000-1000']), /debounce/);
});

test('rejects non-numeric limits', () => {
  assert.throws(() => parseArgs(['--max-steps=abc']), /max-steps/);
  assert.throws(() => parseArgs(['--idle-limit=-1']), /idle-limit/);
});

test('parses --click', () => {
  assert.equal(parseArgs(['--click=3']).click, 3);
});

test('rejects an invalid --click', () => {
  assert.throws(() => parseArgs(['--click=0']), /--click/);
  assert.throws(() => parseArgs(['--click=abc']), /--click/);
});

test('rejects unknown flags', () => {
  assert.throws(() => parseArgs(['--nope']), /Unknown option/);
});

test('rejects a non-http url', () => {
  assert.throws(() => parseArgs(['--url=file:///etc/passwd']), /--url/);
});
