'use strict';

/**
 * macOS adapter: executes code in the Main World of the active Chrome tab
 * through an AppleScript `javascript:` URL injection. No DevTools port needed.
 */

const { execFileSync, execSync } = require('child_process');
const { setTimeout: delay } = require('node:timers/promises');

const { toOneLiner } = require('../bridge-code.js');
const { timing } = require('../timing.js');
const { diagnose, describeRestrictedPage } = require('../preflight.js');

function osa(args) {
  return execFileSync('osascript', args, { encoding: 'utf8' }).trim();
}

/**
 * Chrome sometimes ends up with zero windows (window closed while the app keeps
 * running). Creates a window and restores the given URL when that happens.
 */
function ensureWindow(url) {
  try {
    const count = Number(osa(['-e', 'tell application "Google Chrome" to count windows']));
    if (count > 0) return false;
    osa(['-e', 'tell application "Google Chrome" to make new window']);
    if (url) {
      osa(['-e', `tell application "Google Chrome" to set URL of active tab of front window to "${url}"`]);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * AppleScript body that injects the code and polls for its result.
 *
 * The wait is bounded by wall clock: each `execute ... javascript` costs ~170 ms,
 * so the old `repeat N times` with a 30 ms delay turned a 15 s timeout into
 * ~90 s of a dead tab. `current date` keeps the timeout honest.
 */
function appleScriptLoop({ maxWaitSec, pollDelay }) {
  return `
on run argv
  tell application "Google Chrome"
    set URL of active tab of front window to "javascript:" & (item 1 of argv)
    set started to current date
    repeat
      delay ${pollDelay}
      set res to execute active tab of front window javascript (item 2 of argv)
      if res is not "" and res is not "missing value" then
        return res
      end if
      if ((current date) - started) is greater than or equal to ${maxWaitSec} then
        return "TIMEOUT"
      end if
    end repeat
  end tell
end run
`;
}

function runInMain(fnCode, maxWaitMs = timing().bridgeTimeoutMs) {
  const nonce = 'id_' + Date.now() + '_' + Math.floor(Math.random() * 1000000);

  const oneLiner = toOneLiner(fnCode);

  // The wrapper resolves promises, so page scripts may await timers and
  // wait for navigation themselves — one bridge call instead of polling.
  const code = `void ((() => {
    const finish = (res) => {
      try {
        document.body.dataset.bridgeRes = JSON.stringify(res);
      } catch (e) {
        document.body.dataset.bridgeRes = JSON.stringify({ error: e.message });
      }
      document.body.setAttribute("data-bridge-id", "${nonce}");
    };
    try {
      Promise.resolve((${oneLiner})()).then(finish, (e) => finish({ error: (e && e.message) || String(e) }));
    } catch (e) {
      finish({ error: e.message, stack: e.stack });
    }
  })())`;

  const checkJs = `(() => {
    if (document.body.getAttribute("data-bridge-id") === "${nonce}") {
      return document.body.dataset.bridgeRes || "";
    }
    return "";
  })()`;

  const pollDelay = timing().bridgePollMs / 1000;
  const maxWaitSec = maxWaitMs / 1000;
  const appleScript = appleScriptLoop({ maxWaitSec, pollDelay });

  const raw = (() => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return execFileSync('osascript', ['-e', appleScript, code, checkJs], {
          encoding: 'utf8',
          maxBuffer: 50 * 1024 * 1024,
        }).trim();
      } catch (err) {
        if (attempt === 0 && ensureWindow()) continue;
        return { error: String(err.stderr || err.message).trim() };
      }
    }
    return { error: 'osascript failed' };
  })();

  if (typeof raw !== 'string') return raw;
  if (raw === 'TIMEOUT') return { error: 'TIMEOUT' };
  try {
    return JSON.parse(raw);
  } catch (err) {
    return { error: err.message, raw };
  }
}

function activeTabUrl() {
  return osa(['-e', 'tell application "Google Chrome" to get URL of active tab of front window']);
}

function createMacosPlatform(overrides = {}) {
  const runPage = overrides.evalPage || ((code, { timeoutMs = timing().bridgeTimeoutMs } = {}) => runInMain(code, timeoutMs));
  const countWindows = overrides.countWindows || (() => osa(['-e', 'tell application "Google Chrome" to count windows']));
  const currentUrl = overrides.activeUrl || activeTabUrl;

  return {
    name: 'macos',

    async probe() {
      try {
        countWindows();
      } catch (err) {
        return { ok: false, message: diagnose(err) || err.message };
      }

      const res = await runPage('() => ({ bridge: "ok" })');
      if (!res || res.error) {
        let url = null;
        try {
          url = currentUrl();
        } catch {
          // the tab may be gone; the message below still explains the bridge failure
        }
        const raw = res && res.error ? res.error : 'no bridge response';
        const hint = describeRestrictedPage(url) || diagnose(raw) || raw;
        return { ok: false, message: url ? `${hint}\nActive tab: ${url}` : hint };
      }

      return { ok: true };
    },

    evalPage: runPage,

    async openUrl(url) {
      osa(['-e', `tell application "Google Chrome" to set URL of active tab of front window to "${url}"`]);
      await delay(timing().openUrlSettleMs);
    },

    async ensureWindow(url) {
      return ensureWindow(url);
    },

    async playSound() {
      try {
        execSync('afplay /System/Library/Sounds/Glass.aiff');
      } catch {
        // the chime is cosmetic; never fail the run because of it
      }
    },
  };
}

module.exports = { appleScriptLoop, createMacosPlatform, runInMain, ensureWindow };
