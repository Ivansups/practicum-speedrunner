'use strict';

/**
 * Every pause, poll interval and hard timeout the runner uses, in one place.
 *
 * Defaults are deliberately human: a pause after navigation, after a quiz,
 * before retrying a flaky call — the loop behaves like a person using the UI.
 * Set SPEEDRUN_PACE=fast (see .env.example) to zero exactly those pauses.
 *
 * Waits that protect the result are never zeroed by the fast pace: a click on a
 * detaching element must be decided once, and the step after history.back()
 * must not read the page it just left.
 *
 * User-facing knobs (`SPEEDRUN_IDLE_DELAY`, `SPEEDRUN_DEBOUNCE`, `--idle-limit`)
 * stay in lib/cli.js: those are configuration, not internal pacing.
 */
const DEFAULT_TIMING = Object.freeze({
  // --- Bridge ---
  bridgePollMs: 30, // AppleScript loop step while waiting for the page result
  bridgeTimeoutMs: 15000, // one bridge call, page script waits inside it
  bridgeTimeoutPadMs: 3000, // extra on top of the in-page deadline
  cdpProbeTimeoutMs: 3000, // Windows: /json/list request
  cdpProbeCallMs: 5000, // Windows: preflight evaluate

  // --- Human pacing (zeroed by SPEEDRUN_PACE=fast) ---
  openUrlSettleMs: 1500, // let the SPA boot after --url
  quizSettleMs: 600, // let the quiz UI settle before the next click
  bridgeErrorPauseMs: 1200, // breathe before retrying a failed bridge call

  // --- Result-protecting waits (kept in fast pace) ---
  clickSettleMs: 250, // one click, one decision: prevents skipping a lesson
  backWaitMs: 2000, // cap for "wait until history.back() changed the URL"
  idleBackoffMaxMs: 3000, // ceiling for the growing pause between idle retries

  // --- Boot and idle ---
  readyTimeoutSec: 20, // wait for the SPA to hydrate instead of counting it as idle
  readyPollMs: 250, // how often the page checks whether it has booted

  // --- Task verification ---
  solveTimeoutSec: 10, // wait for "solved" after pasting the solution
  solvePollMs: 250, // how often the page script re-checks the task
  checkTimeoutSec: 12, // wait for "solved" after a bare check click

  // --- Lesson advance ---
  advanceTimeoutSec: 12, // wait for the page to change after a click
  advancePollMs: 120, // how often the page script re-checks the fingerprint
});

/** Values that exist only to look human: the fast pace turns them off. */
const FAST_PACE = Object.freeze({
  openUrlSettleMs: 0,
  quizSettleMs: 0,
  bridgeErrorPauseMs: 0,
});

const FAST_PACE_VALUE = /^(fast|0|off|no)$/i;

function resolveTiming(env = process.env) {
  const fast = FAST_PACE_VALUE.test(String(env.SPEEDRUN_PACE || '').trim());
  return Object.freeze({ ...DEFAULT_TIMING, ...(fast ? FAST_PACE : {}) });
}

/** Resolved on every call, so .env and the environment always win. */
function timing(env = process.env) {
  return resolveTiming(env);
}

module.exports = { DEFAULT_TIMING, FAST_PACE, resolveTiming, timing };
