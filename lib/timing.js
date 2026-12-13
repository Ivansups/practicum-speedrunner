'use strict';

/**
 * Every pause, poll interval and hard timeout the runner uses, in one place.
 *
 * Two kinds of numbers live here:
 *   - bridge:   how long Node waits for the page script (macOS AppleScript / CDP);
 *   - pace:     pauses around a UI action (navigation, modal, error recovery).
 *
 * User-facing knobs (`SPEEDRUN_IDLE_DELAY`, `SPEEDRUN_DEBOUNCE`, `--idle-limit`)
 * stay in lib/cli.js: those are configuration, not internal pacing.
 */
const TIMING = Object.freeze({
  // --- Bridge ---
  bridgePollMs: 30, // AppleScript loop step while waiting for the page result
  bridgeTimeoutMs: 15000, // one bridge call, page script waits inside it
  bridgeTimeoutPadMs: 3000, // extra on top of the in-page deadline
  openUrlSettleMs: 1500, // pause after navigation so the SPA boots
  cdpProbeTimeoutMs: 3000, // Windows: /json/list request
  cdpProbeCallMs: 5000, // Windows: preflight evaluate

  // --- Task verification ---
  solveTimeoutSec: 6, // wait for "solved" after pasting the solution
  solvePollMs: 250, // how often the page script re-checks the task
  checkTimeoutSec: 8, // wait for "solved" after a bare check click

  // --- Lesson advance ---
  advanceTimeoutSec: 8, // wait for the page to change after a click
  advancePollMs: 120, // how often the page script re-checks the fingerprint
  clickSettleMs: 250, // grace period when the clicked element detached
  quizSettleMs: 600, // let the quiz UI settle before advancing

  // --- Recovery ---
  backSettleMs: 2500, // after history.back() from the BACK action
  forbiddenSettleMs: 2000, // after history.back() from a 403
  bridgeErrorPauseMs: 1200, // before retrying a failed bridge call
});

module.exports = { TIMING };
