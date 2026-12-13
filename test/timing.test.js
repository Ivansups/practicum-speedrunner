'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { TIMING } = require('../lib/timing.js');

/**
 * The exact numbers the loop used before they were collected into one place.
 * This table is the regression guard: touching a value here means changing
 * runtime behavior, which must be a deliberate commit of its own.
 */
const EXPECTED = {
  bridgePollMs: 30,
  bridgeTimeoutMs: 15000,
  bridgeTimeoutPadMs: 3000,
  openUrlSettleMs: 1500,
  cdpProbeTimeoutMs: 3000,
  cdpProbeCallMs: 5000,
  solveTimeoutSec: 6,
  solvePollMs: 250,
  checkTimeoutSec: 8,
  advanceTimeoutSec: 8,
  advancePollMs: 120,
  clickSettleMs: 250,
  quizSettleMs: 600,
  backSettleMs: 2500,
  forbiddenSettleMs: 2000,
  bridgeErrorPauseMs: 1200,
};

test('timing table keeps the numbers the loop always used', () => {
  assert.deepEqual({ ...TIMING }, EXPECTED);
});

test('timing table is frozen so a run cannot drift mid-flight', () => {
  assert.ok(Object.isFrozen(TIMING));
  assert.throws(() => {
    TIMING.solvePollMs = 1;
  }, TypeError);
});

test('every timing is a positive whole number with a unit suffix', () => {
  for (const [key, value] of Object.entries(TIMING)) {
    assert.match(key, /(Ms|Sec)$/, `unit suffix is missing on ${key}`);
    assert.ok(Number.isInteger(value) && value > 0, `${key} must be a positive integer, got ${value}`);
  }
});
