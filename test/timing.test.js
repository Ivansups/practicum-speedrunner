'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { DEFAULT_TIMING, FAST_PACE, resolveTiming, timing } = require('../lib/timing.js');

/**
 * Human defaults: the loop behaves like a person reading the page.
 * Anything here that changes must be a deliberate commit of its own.
 */
const EXPECTED_HUMAN = {
  bridgePollMs: 30,
  bridgeTimeoutMs: 15000,
  bridgeTimeoutPadMs: 3000,
  cdpProbeTimeoutMs: 3000,
  cdpProbeCallMs: 5000,
  openUrlSettleMs: 1500,
  quizSettleMs: 600,
  bridgeErrorPauseMs: 1200,
  clickSettleMs: 250,
  backWaitMs: 2000,
  idleBackoffMaxMs: 3000,
  readyTimeoutSec: 20,
  readyPollMs: 250,
  solveTimeoutSec: 10,
  solvePollMs: 250,
  checkTimeoutSec: 12,
  advanceTimeoutSec: 12,
  advancePollMs: 120,
};

test('defaults are the human pacing the loop always used', () => {
  assert.deepEqual({ ...DEFAULT_TIMING }, EXPECTED_HUMAN);
  assert.deepEqual({ ...resolveTiming({}) }, EXPECTED_HUMAN);
});

test('SPEEDRUN_PACE=fast zeroes only the pauses that exist to look human', () => {
  const fast = resolveTiming({ SPEEDRUN_PACE: 'fast' });
  for (const key of Object.keys(FAST_PACE)) {
    assert.equal(fast[key], 0, `${key} must be 0 in fast pace`);
  }
  for (const [key, value] of Object.entries(EXPECTED_HUMAN)) {
    if (key in FAST_PACE) continue;
    assert.equal(fast[key], value, `${key} must not change with the pace`);
  }
});

test('fast pace message is case and whitespace tolerant', () => {
  for (const raw of ['fast', 'FAST', ' fast ']) {
    assert.equal(resolveTiming({ SPEEDRUN_PACE: raw }).quizSettleMs, 0, raw);
  }
  for (const raw of ['', 'human', 'slow']) {
    assert.equal(resolveTiming({ SPEEDRUN_PACE: raw }).quizSettleMs, 600, raw);
  }
});

test('waits that protect the result survive the fast pace', () => {
  const fast = resolveTiming({ SPEEDRUN_PACE: 'fast' });
  // Without it a click on a detaching element is decided twice and can skip a lesson.
  assert.ok(fast.clickSettleMs > 0);
  // Without it the next step reads the page it just backed out of and backs twice.
  assert.ok(fast.backWaitMs > 0);
  assert.ok(fast.solveTimeoutSec > 0 && fast.advanceTimeoutSec > 0 && fast.bridgeTimeoutMs > 0);
});

test('timing() reads the environment on every call', () => {
  const saved = process.env.SPEEDRUN_PACE;
  try {
    process.env.SPEEDRUN_PACE = 'fast';
    assert.equal(timing().quizSettleMs, 0);
    delete process.env.SPEEDRUN_PACE;
    assert.equal(timing().quizSettleMs, 600);
  } finally {
    if (saved === undefined) delete process.env.SPEEDRUN_PACE;
    else process.env.SPEEDRUN_PACE = saved;
  }
});

test('the resolved table is frozen so a run cannot drift mid-flight', () => {
  const fast = resolveTiming({ SPEEDRUN_PACE: 'fast' });
  assert.ok(Object.isFrozen(fast));
  assert.throws(() => {
    fast.solvePollMs = 1;
  }, TypeError);
});

test('every timing is a whole number with a unit suffix', () => {
  for (const [key, value] of Object.entries(DEFAULT_TIMING)) {
    assert.match(key, /(Ms|Sec)$/, `unit suffix is missing on ${key}`);
    assert.ok(Number.isInteger(value) && value >= 0, `${key} must be a non-negative integer, got ${value}`);
  }
});
