'use strict';

/**
 * Windows adapter: talks to Chrome through the DevTools protocol
 * (`--remote-debugging-port`), because there is no AppleScript here.
 */

const { execFile } = require('child_process');
const { setTimeout: delay } = require('node:timers/promises');

const { toOneLiner } = require('../bridge-code.js');
const { timing } = require('../timing.js');
const { diagnose } = require('../preflight.js');
const cdp = require('./cdp.js');

function cdpHint(port, reason) {
  return `${cdp.connectionHint(port, reason)}

${diagnose('remote-debugging-port')}`;
}

function createWindowsPlatform({ port = cdp.DEFAULT_PORT, cdpEvaluate, evalPage } = {}) {
  const evaluateOnPage = cdpEvaluate || ((expression, options) => cdp.evaluate(expression, { port, ...options }));

  const runPage =
    evalPage ||
    (async (fnCode, { timeoutMs = timing().bridgeTimeoutMs } = {}) => {
      const expression = `(${toOneLiner(fnCode)})()`;
      try {
        const value = await evaluateOnPage(expression, { timeoutMs });
        return value === undefined ? null : value;
      } catch (err) {
        return { error: err.message };
      }
    });

  return {
    name: 'windows',

    async probe() {
      try {
        const res = await runPage('() => ({ bridge: "ok" })', { timeoutMs: timing().cdpProbeCallMs });
        if (!res || res.error) {
          return { ok: false, message: cdpHint(port, res && res.error) };
        }
        return { ok: true };
      } catch (err) {
        return { ok: false, message: cdpHint(port, err.message) };
      }
    },

    evalPage: runPage,

    async openUrl(url) {
      await runPage(`() => { window.location.href = ${JSON.stringify(url)}; }`).catch(() => undefined);
      await delay(timing().openUrlSettleMs);
    },

    async ensureWindow() {
      // Chrome keeps at least one window while the debug port is open.
      return false;
    },

    async playSound() {
      if (process.platform !== 'win32') return;
      execFile('powershell', ['-NoProfile', '-Command', '[console]::beep(1000, 500)'], () => {
        // the chime is cosmetic; never fail the run because of it
      });
    },
  };
}

module.exports = { createWindowsPlatform };
