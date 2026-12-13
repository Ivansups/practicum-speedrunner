'use strict';

const { createMacosPlatform } = require('./macos.js');
const { createWindowsPlatform } = require('./windows.js');

const BY_PLATFORM = {
  darwin: 'macos',
  win32: 'windows',
};

const SUPPORTED = Object.keys(BY_PLATFORM).map((key) => `${key} -> ${BY_PLATFORM[key]}`).join(', ');

/**
 * Chooses the platform adapter. `SPEEDRUN_TRANSPORT=macos|windows` forces one,
 * which is handy for debugging the CDP path from another OS.
 */
function createPlatform({ platform = process.platform, env = process.env, port } = {}) {
  const forced = String(env.SPEEDRUN_TRANSPORT || '').trim().toLowerCase();
  if (forced && !['macos', 'windows'].includes(forced)) {
    throw new Error(`SPEEDRUN_TRANSPORT expects "macos" or "windows", got "${forced}"`);
  }

  const target = forced || BY_PLATFORM[platform];
  if (!target) {
    throw new Error(
      `unsupported platform "${platform}" (${SUPPORTED}); override with SPEEDRUN_TRANSPORT`,
    );
  }

  if (target === 'windows') {
    const cdpPort = port ?? Number(env.SPEEDRUN_CDP_PORT || 9222);
    return createWindowsPlatform({ port: cdpPort });
  }

  return createMacosPlatform();
}

module.exports = { createPlatform };
