'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createPlatform } = require('../lib/platform/index.js');
const { createMacosPlatform, appleScriptLoop } = require('../lib/platform/macos.js');
const { createWindowsPlatform } = require('../lib/platform/windows.js');

const CONTRACT = ['probe', 'evalPage', 'openUrl', 'ensureWindow', 'playSound'];

test('the AppleScript wait is bounded by wall clock, not by iteration count', () => {
  const script = appleScriptLoop({ maxWaitSec: 15, pollDelay: 0.03 });
  assert.match(script, /current date/);
  assert.match(script, /is greater than or equal to 15/);
  assert.match(script, /delay 0\.03/);
  assert.match(script, /TIMEOUT/);
  assert.equal(
    /repeat \d+ times/.test(script),
    false,
    'a fixed iteration count made a 15 s timeout take ~90 s: each execute costs ~170 ms',
  );
});

test('picks the macos adapter on darwin', () => {
  assert.equal(createPlatform({ platform: 'darwin' }).name, 'macos');
});

test('picks the windows adapter on win32', () => {
  assert.equal(createPlatform({ platform: 'win32' }).name, 'windows');
});

test('SPEEDRUN_TRANSPORT overrides platform detection', () => {
  const chosen = createPlatform({ platform: 'darwin', env: { SPEEDRUN_TRANSPORT: 'windows' } });
  assert.equal(chosen.name, 'windows');
  const chosen2 = createPlatform({ platform: 'win32', env: { SPEEDRUN_TRANSPORT: 'macos' } });
  assert.equal(chosen2.name, 'macos');
});

test('rejects an unsupported platform with a readable message', () => {
  assert.throws(() => createPlatform({ platform: 'linux' }), /unsupported/i);
  assert.throws(() => createPlatform({ platform: 'darwin', env: { SPEEDRUN_TRANSPORT: 'warp' } }), /SPEEDRUN_TRANSPORT/);
});

test('both adapters implement the same contract', () => {
  for (const platform of ['darwin', 'win32']) {
    const adapter = createPlatform({ platform });
    for (const method of CONTRACT) {
      assert.equal(typeof adapter[method], 'function', `${adapter.name}.${method}`);
    }
  }
});

test('macos probe maps a closed Chrome to a hint', async () => {
  const adapter = createMacosPlatform({
    countWindows: () => {
      throw new Error("Application isn't running. (-600)");
    },
    evalPage: async () => ({ bridge: 'ok' }),
    activeUrl: () => 'https://practicum.yandex.ru/',
  });
  const res = await adapter.probe();
  assert.equal(res.ok, false);
  assert.match(res.message, /Google Chrome/);
});

test('macos probe succeeds when the bridge answers', async () => {
  const adapter = createMacosPlatform({
    countWindows: () => '1',
    evalPage: async () => ({ bridge: 'ok' }),
    activeUrl: () => 'https://practicum.yandex.ru/',
  });
  assert.deepEqual(await adapter.probe(), { ok: true });
});

test('windows probe explains how to start Chrome with the debug port', async () => {
  const adapter = createWindowsPlatform({
    evalPage: async () => {
      throw new Error('connect ECONNREFUSED 127.0.0.1:9222');
    },
  });
  const res = await adapter.probe();
  assert.equal(res.ok, false);
  assert.match(res.message, /--remote-debugging-port=9222/);
});

test('windows probe succeeds when the page answers', async () => {
  const adapter = createWindowsPlatform({ evalPage: async () => ({ bridge: 'ok' }) });
  assert.deepEqual(await adapter.probe(), { ok: true });
});

test('windows evalPage sends a single-line function expression', async () => {
  let sent = '';
  const adapter = createWindowsPlatform({
    cdpEvaluate: async (expression) => {
      sent = expression;
      return 42;
    },
  });
  const value = await adapter.evalPage(`() => {
    // comment
    return 42;
  }`);
  assert.equal(value, 42);
  assert.match(sent, /^\(\(\) => \{.*\}\)\(\)$/s);
  assert.equal(sent.includes('\n'), false);
});

test('windows evalPage reports bridge failures as { error }', async () => {
  const adapter = createWindowsPlatform({
    cdpEvaluate: async () => {
      throw new Error('CDP socket error');
    },
  });
  const res = await adapter.evalPage('() => 1');
  assert.match(res.error, /CDP socket error/);
});

test('windows openUrl navigates through the page context', async () => {
  let sent = '';
  const adapter = createWindowsPlatform({
    cdpEvaluate: async (expression) => {
      sent = expression;
      return undefined;
    },
  });
  await adapter.openUrl('https://practicum.yandex.ru/');
  assert.match(sent, /location\.href = "https:\/\/practicum\.yandex\.ru\/"/);
});

test('windows ensureWindow is a no-op', async () => {
  const adapter = createWindowsPlatform({ cdpEvaluate: async () => undefined });
  assert.equal(await adapter.ensureWindow('https://practicum.yandex.ru/'), false);
});
