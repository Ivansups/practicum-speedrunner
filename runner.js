/**
 * Zero-Latency Google Chrome Main-World Bridge for macOS
 * Executes JavaScript directly inside the active web page (Main World),
 * with full access to window, DOM expando properties, React Fiber, and Monaco Editor.
 */

const { execFileSync } = require('child_process');

function runInMain(fnCode, maxWaitSec = 6) {
  const nonce = 'id_' + Date.now() + '_' + Math.floor(Math.random() * 1000000);
  
  // Strip single-line and multi-line comments so removing newlines will never break syntax
  const cleanedFn = fnCode
    .replace(/\/\/[^\r\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');

  const code = `void ((() => {
    try {
      const res = (${cleanedFn})();
      document.body.dataset.bridgeRes = JSON.stringify(res);
      document.body.setAttribute("data-bridge-id", "${nonce}");
    } catch(e) {
      document.body.dataset.bridgeRes = JSON.stringify({ error: e.message, stack: e.stack });
      document.body.setAttribute("data-bridge-id", "${nonce}");
    }
  })())`.replace(/\r?\n/g, ' ');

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

  const raw = execFileSync('osascript', ['-e', appleScript, code, checkJs], { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 }).trim();
  if (raw === 'TIMEOUT') return { error: 'TIMEOUT' };
  try {
    return JSON.parse(raw);
  } catch (e) {
    return { error: e.message, raw };
  }
}

module.exports = { runInMain };
