'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { describeRestrictedPage, diagnose } = require('../lib/preflight.js');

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

test('diagnoses an unreachable DevTools port', () => {
  const hint = diagnose('connect ECONNREFUSED 127.0.0.1:9222');
  assert.match(hint, /--remote-debugging-port=9222/);
});

test('returns null for an unknown error', () => {
  assert.equal(diagnose('something else'), null);
});

test('flags chrome:// pages where javascript: URLs are blocked', () => {
  assert.match(describeRestrictedPage('chrome://newtab/'), /chrome:\/\//);
  assert.equal(describeRestrictedPage('https://practicum.yandex.ru/'), null);
  assert.equal(describeRestrictedPage(null), null);
});
