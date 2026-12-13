'use strict';

const AUTOMATION_HINT = `macOS blocked automation. Allow it:
  System Settings → Privacy & Security → Automation → enable "Google Chrome" for Terminal (or your IDE).`;

const JS_FROM_APPLE_EVENTS_HINT = `Google Chrome blocks JavaScript from Apple Events. Enable it:
  Google Chrome → View → Developer → Allow JavaScript from Apple Events.`;

const CHROME_NOT_RUNNING_HINT = `Google Chrome is not running. Open Chrome with a Practicum tab, then run again.`;

const TIMEOUT_HINT = `The bridge timed out: the active Chrome tab must be a practicum.yandex.ru page.
Check that the Practicum tab is focused and "Allow JavaScript from Apple Events" is on.`;

function diagnose(err) {
  const msg = String(err && err.message ? err.message : err || '');

  if (/not authorized to send apple events|not allowed to send apple events|-1743/i.test(msg)) {
    return AUTOMATION_HINT;
  }
  if (/javascript from apple events|executing javascript through applescript/i.test(msg)) {
    return JS_FROM_APPLE_EVENTS_HINT;
  }
  if (/isn't running|is not running|-600\b/i.test(msg)) {
    return CHROME_NOT_RUNNING_HINT;
  }
  if (/timeout|missing value/i.test(msg)) {
    return TIMEOUT_HINT;
  }
  return null;
}

const RESTRICTED_PAGE_HINT = `The active tab is a chrome:// (or new tab) page: Chrome blocks javascript: URLs there.
Open the Practicum lesson in the active tab and run again.`;

function describeRestrictedPage(url) {
  if (!url) return null;
  return /^(chrome|chrome-extension|about|devtools|view-source):/i.test(url) ? RESTRICTED_PAGE_HINT : null;
}

/**
 * Verifies that Chrome is reachable and that the Main World bridge answers.
 * Both dependencies are injected so the check stays testable off-macOS.
 */
function checkEnvironment({ countWindows, probe, activeUrl }) {
  try {
    countWindows();
  } catch (err) {
    return { ok: false, message: diagnose(err) || err.message };
  }

  const res = probe();
  if (!res || res.error) {
    const raw = res && res.error ? res.error : 'no bridge response';
    const url = (() => {
      try {
        return activeUrl ? activeUrl() : null;
      } catch {
        return null;
      }
    })();
    const hint = describeRestrictedPage(url) || diagnose(raw) || raw;
    return { ok: false, message: url ? `${hint}\nActive tab: ${url}` : hint };
  }

  return { ok: true };
}

module.exports = {
  checkEnvironment,
  describeRestrictedPage,
  diagnose,
  AUTOMATION_HINT,
  JS_FROM_APPLE_EVENTS_HINT,
  CHROME_NOT_RUNNING_HINT,
  RESTRICTED_PAGE_HINT,
  TIMEOUT_HINT,
};
