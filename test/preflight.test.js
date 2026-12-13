'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { checkEnvironment, describeRestrictedPage, diagnose } = require('../lib/preflight.js');

test('diagnoses a missing macOS automation permission', () => {
  const hint = diagnose('execution error: Not authorized to send Apple events to Google Chrome. (-1743)');
  assert.match(hint, /Автоматизация|Privacy & Security/);
});

test('diagnoses disabled JavaScript from Apple Events', () => {
  const hint = diagnose('Google Chrome got an error: Executing JavaScript through AppleScript is turned off.');
  assert.match(hint, /Allow JavaScript from Apple Events/);
});

test('diagnoses a closed Chrome', () => {
  const hint = diagnose("Application isn't running. (-600)");
  assert.match(hint, /Google Chrome/);
});

test('returns null for an unknown error', () => {
  assert.equal(diagnose('something else'), null);
});

test('passes when the probe succeeds', () => {
  const res = checkEnvironment({
    countWindows: () => '1',
    probe: () => ({ ok: true }),
  });
  assert.equal(res.ok, true);
  assert.equal(res.message, undefined);
});

test('fails with a hint when Chrome is not running', () => {
  const res = checkEnvironment({
    countWindows: () => {
      throw new Error("Application isn't running. (-600)");
    },
    probe: () => ({ ok: true }),
  });
  assert.equal(res.ok, false);
  assert.match(res.message, /Google Chrome/);
});

test('fails when the bridge probe returns an error', () => {
  const res = checkEnvironment({
    countWindows: () => '1',
    probe: () => ({ error: 'TIMEOUT' }),
  });
  assert.equal(res.ok, false);
  assert.match(res.message, /TIMEOUT|Apple Events/);
});

test('falls back to the raw error when nothing matches', () => {
  const res = checkEnvironment({
    countWindows: () => {
      throw new Error('weird failure');
    },
    probe: () => ({ ok: true }),
  });
  assert.equal(res.ok, false);
  assert.match(res.message, /weird failure/);
});

test('flags chrome:// pages where javascript: URLs are blocked', () => {
  assert.match(describeRestrictedPage('chrome://newtab/'), /chrome:\/\//);
  assert.equal(describeRestrictedPage('https://practicum.yandex.ru/'), null);
});

test('includes the active tab url in a bridge failure message', () => {
  const res = checkEnvironment({
    countWindows: () => '1',
    probe: () => ({ error: 'TIMEOUT' }),
    activeUrl: () => 'chrome://newtab/',
  });
  assert.equal(res.ok, false);
  assert.match(res.message, /chrome:\/\/newtab/);
  assert.match(res.message, /javascript:/);
});
