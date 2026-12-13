/**
 * Zero-Latency Google Chrome Main-World Bridge for macOS
 * Executes JavaScript directly inside the active web page (Main World),
 * with full access to window, DOM expando properties, React Fiber, and Monaco Editor.
 */

const { execFileSync } = require('child_process');
const { toOneLiner } = require('./lib/bridge-code.js');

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
  } catch (err) {
    return false;
  }
}

function runInMain(fnCode, maxWaitSec = 6) {
  const nonce = 'id_' + Date.now() + '_' + Math.floor(Math.random() * 1000000);

  const oneLiner = toOneLiner(fnCode);

  const code = `void ((() => {
    try {
      const res = (${oneLiner})();
      document.body.dataset.bridgeRes = JSON.stringify(res);
      document.body.setAttribute("data-bridge-id", "${nonce}");
    } catch(e) {
      document.body.dataset.bridgeRes = JSON.stringify({ error: e.message, stack: e.stack });
      document.body.setAttribute("data-bridge-id", "${nonce}");
    }
  })())`;

  const checkJs = `(() => {
    if (document.body.getAttribute("data-bridge-id") === "${nonce}") {
      return document.body.dataset.bridgeRes || "";
    }
    return "";
  })()`;

  const appleScript = `
on run argv
  tell application "Google Chrome"
    set URL of active tab of front window to "javascript:" & (item 1 of argv)
    repeat ${Math.ceil(maxWaitSec * 10)} times
      delay 0.1
      set res to execute active tab of front window javascript (item 2 of argv)
      if res is not "" and res is not "missing value" then
        return res
      end if
    end repeat
    return "TIMEOUT"
  end tell
end run
`;

  const raw = (() => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return execFileSync('osascript', ['-e', appleScript, code, checkJs], { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 }).trim();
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
  } catch (e) {
    return { error: e.message, raw };
  }
}

module.exports = { runInMain, ensureWindow };
