'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { toOneLiner } = require('../lib/bridge-code.js');

test('keeps double slashes inside string literals', () => {
  const out = toOneLiner(`() => { const u = 'https://practicum.yandex.ru/x'; return u; }`);
  assert.match(out, /https:\/\/practicum\.yandex\.ru\/x/);
});

test('strips line and block comments', () => {
  const out = toOneLiner(`() => {
    // a comment
    /* another
       comment */
    return 1; // trailing
  }`);
  assert.equal(out.includes('comment'), false);
  assert.match(out, /return 1/);
  assert.equal(out.includes('\n'), false);
});

test('does not treat comment markers inside templates as comments', () => {
  const out = toOneLiner('() => { return `a // b /* c */`; }');
  assert.match(out, /a \/\/ b \/\* c \*\//);
});

test('respects escapes inside strings', () => {
  const out = toOneLiner(String.raw`() => { const s = 'it\'s // fine'; return s; }`);
  assert.match(out, /fine/);
});

test('flattens the whole function to a single line', () => {
  const out = toOneLiner(`() => {
    const a = 1;
    const b = 2;
    return a + b;
  }`);
  assert.equal(out.includes('\n'), false);
  assert.match(out, /const a = 1; const b = 2; return a \+ b;/);
});

test('escapes newlines inside template literals instead of dropping them', () => {
  const out = toOneLiner('() => { return `line1\nline2`; }');
  assert.equal(out.includes('\n'), false);
  assert.match(out, /line1\\nline2/);
});

test('preserves repeated spaces inside string literals', () => {
  const out = toOneLiner("() => { return 'a  b'; }");
  assert.match(out, /'a  b'/);
});

test('rejects input that is not a function expression', () => {
  assert.throws(() => toOneLiner('const x = 1;'), /function expression/);
});
