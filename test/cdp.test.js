'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { pickTarget, listTargets, evaluate } = require('../lib/platform/cdp.js');

const practicum = {
  id: 'A',
  type: 'page',
  url: 'https://practicum.yandex.ru/learn/x/',
  webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/A',
};
const other = {
  id: 'B',
  type: 'page',
  url: 'https://example.com/',
  webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/B',
};
const worker = { id: 'C', type: 'service_worker', url: 'https://example.com/sw.js' };

test('pickTarget prefers the practicum tab', () => {
  assert.equal(pickTarget([worker, other, practicum]).id, 'A');
});

test('pickTarget falls back to the first page with a socket', () => {
  assert.equal(pickTarget([worker, other]).id, 'B');
});

test('pickTarget returns null when there is nothing to attach to', () => {
  assert.equal(pickTarget([]), null);
  assert.equal(pickTarget([worker]), null);
});

test('listTargets explains how to start Chrome when the port is closed', async () => {
  const fetchImpl = async () => {
    throw new Error('connect ECONNREFUSED 127.0.0.1:9222');
  };
  await assert.rejects(() => listTargets(9222, { fetchImpl }), /--remote-debugging-port=9222/);
});

test('listTargets rejects a non-list payload', async () => {
  const fetchImpl = async () => ({ ok: true, json: async () => ({ nope: true }) });
  await assert.rejects(() => listTargets(9222, { fetchImpl }), /json\/list/);
});

class FakeSocket {
  constructor() {
    this.listeners = {};
    this.sent = [];
  }

  addEventListener(type, fn) {
    this.listeners[type] = fn;
  }

  send(payload) {
    this.sent.push(JSON.parse(payload));
  }

  close() {
    this.closed = true;
  }
}

function fakeEnv(respond) {
  const fetchImpl = async () => ({ ok: true, json: async () => [practicum] });
  function WebSocketImpl() {
    const socket = new FakeSocket();
    setTimeout(() => {
      socket.listeners.open?.();
      const request = socket.sent[0];
      socket.listeners.message?.({ data: JSON.stringify(respond(request)) });
    }, 0);
    return socket;
  }
  return { fetchImpl, WebSocketImpl };
}

test('evaluate returns the value of a successful Runtime.evaluate', async () => {
  const env = fakeEnv((req) => ({
    id: req.id,
    result: { result: { value: { ok: true, echo: req.params.expression } } },
  }));
  const value = await evaluate('(() => ({ ok: true }))()', env);
  assert.equal(value.ok, true);
  assert.match(value.echo, /ok: true/);
});

test('evaluate surfaces page exceptions', async () => {
  const env = fakeEnv((req) => ({
    id: req.id,
    result: { exceptionDetails: { text: 'ReferenceError: x is not defined' } },
  }));
  await assert.rejects(() => evaluate('x', env), /ReferenceError/);
});

test('evaluate surfaces CDP protocol errors', async () => {
  const env = fakeEnv((req) => ({ id: req.id, error: { message: 'Cannot find context' } }));
  await assert.rejects(() => evaluate('x', env), /Cannot find context/);
});

test('evaluate times out when the page never answers', async () => {
  const fetchImpl = async () => ({ ok: true, json: async () => [practicum] });
  function WebSocketImpl() {
    const socket = new FakeSocket();
    setTimeout(() => socket.listeners.open?.(), 0);
    return socket;
  }
  await assert.rejects(
    () => evaluate('x', { fetchImpl, WebSocketImpl, timeoutMs: 20 }),
    /timed out/,
  );
});
