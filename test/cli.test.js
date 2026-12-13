'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { parseArgs, parseEnv, usage, DEFAULTS } = require('../lib/cli.js');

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

test('parses --status, --cdp-port and SPEEDRUN_CDP_PORT', () => {
  assert.equal(parseArgs(['--status']).status, true);
  assert.equal(parseArgs(['--cdp-port=9333']).cdpPort, 9333);
  assert.equal(parseEnv({ SPEEDRUN_CDP_PORT: '9223' }).cdpPort, 9223);
  assert.throws(() => parseArgs(['--cdp-port=0']), /--cdp-port/);
});

test('rejects unknown flags', () => {
  assert.throws(() => parseArgs(['--nope']), /Unknown option/);
});

test('rejects a non-http url', () => {
  assert.throws(() => parseArgs(['--url=file:///etc/passwd']), /--url/);
});

test('reads debounce from SPEEDRUN_DEBOUNCE', () => {
  assert.deepEqual(parseEnv({ SPEEDRUN_DEBOUNCE: '0' }), { debounceMinMs: 0, debounceMaxMs: 0 });
  assert.deepEqual(parseEnv({ SPEEDRUN_DEBOUNCE: '3000' }), { debounceMinMs: 3000, debounceMaxMs: 3000 });
  assert.deepEqual(parseEnv({ SPEEDRUN_DEBOUNCE: '2000-4000' }), {
    debounceMinMs: 2000,
    debounceMaxMs: 4000,
  });
});

test('accepts SPEEDRUN_DEBOUNCE=off as immediate solving', () => {
  assert.deepEqual(parseEnv({ SPEEDRUN_DEBOUNCE: 'off' }), { debounceMinMs: 0, debounceMaxMs: 0 });
});

test('keeps random debounce when SPEEDRUN_DEBOUNCE is unset', () => {
  assert.deepEqual(parseEnv({}), {});
});

test('defaults are human, the environment makes them fast', () => {
  const human = parseArgs([]);
  assert.deepEqual([human.debounceMinMs, human.debounceMaxMs], [5000, 15000]);
  assert.equal(human.idleDelayMs, 600);

  const fast = parseArgs([], { SPEEDRUN_DEBOUNCE: '0', SPEEDRUN_IDLE_DELAY: '0' });
  assert.deepEqual([fast.debounceMinMs, fast.debounceMaxMs], [0, 0]);
  assert.equal(fast.idleDelayMs, 0);
});

test('reads limits and sound from the environment', () => {
  const env = parseEnv({ SPEEDRUN_MAX_STEPS: '50', SPEEDRUN_IDLE_LIMIT: '2', SPEEDRUN_SOUND: '0' });
  assert.equal(env.maxSteps, 50);
  assert.equal(env.idleLimit, 2);
  assert.equal(env.sound, false);
});

test('cli flags override the environment', () => {
  const opts = parseArgs(['--debounce=100'], { SPEEDRUN_DEBOUNCE: '3000', SPEEDRUN_MAX_STEPS: '50' });
  assert.equal(opts.debounceMinMs, 100);
  assert.equal(opts.debounceMaxMs, 100);
  assert.equal(opts.maxSteps, 50);
});

test('rejects an invalid environment value with the variable name', () => {
  assert.throws(() => parseEnv({ SPEEDRUN_DEBOUNCE: 'abc' }), /SPEEDRUN_DEBOUNCE/);
  assert.throws(() => parseEnv({ SPEEDRUN_MAX_STEPS: '0' }), /SPEEDRUN_MAX_STEPS/);
  assert.throws(() => parseEnv({ SPEEDRUN_SOUND: 'maybe' }), /SPEEDRUN_SOUND/);
});
