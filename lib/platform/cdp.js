'use strict';

const { timing } = require('../timing.js');

const DEFAULT_PORT = 9222;

function connectionHint(port, err) {
  const reason = err && err.message ? err.message : String(err || 'unknown error');
  return `Cannot reach Chrome DevTools on 127.0.0.1:${port} (${reason}).
Start Chrome with --remote-debugging-port=${port} and a practicum.yandex.ru tab.`;
}

async function listTargets(port = DEFAULT_PORT, { fetchImpl = globalThis.fetch, timeoutMs = timing().cdpProbeTimeoutMs } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(`http://127.0.0.1:${port}/json/list`, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const targets = await res.json();
    if (!Array.isArray(targets)) throw new Error('unexpected /json/list payload');
    return targets;
  } catch (err) {
    throw new Error(connectionHint(port, err));
  } finally {
    clearTimeout(timer);
  }
}

function pickTarget(targets) {
  const pages = (targets || []).filter(
    (t) => t && t.type === 'page' && !t.parentId && t.webSocketDebuggerUrl,
  );
  return pages.find((t) => /practicum\.yandex\.ru/.test(t.url || '')) || pages[0] || null;
}

/**
 * Evaluates an expression in the page through CDP.
 * Dependencies are injectable so the client stays testable without Chrome.
 */
async function evaluate(
  expression,
  {
    port = DEFAULT_PORT,
    timeoutMs = timing().bridgeTimeoutMs,
    fetchImpl = globalThis.fetch,
    WebSocketImpl = globalThis.WebSocket,
  } = {},
) {
  const targets = await listTargets(port, { fetchImpl });
  const target = pickTarget(targets);
  if (!target) throw new Error('No page target with a WebSocket. Open a Chrome tab first.');

  return new Promise((resolve, reject) => {
    let socket;
    try {
      socket = new WebSocketImpl(target.webSocketDebuggerUrl);
    } catch (err) {
      reject(new Error(connectionHint(port, err)));
      return;
    }

    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // closing a dead socket is not an error
      }
      fn(value);
    };

    const timer = setTimeout(
      () => finish(reject, new Error(`CDP evaluate timed out after ${timeoutMs}ms`)),
      timeoutMs,
    );

    socket.addEventListener('open', () => {
      socket.send(
        JSON.stringify({
          id: 1,
          method: 'Runtime.evaluate',
          params: { expression, returnByValue: true, awaitPromise: true },
        }),
      );
    });

    socket.addEventListener('message', (event) => {
      let message;
      try {
        message = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data));
      } catch {
        return;
      }
      if (message.id !== 1) return;
      if (message.error) return finish(reject, new Error(`CDP error: ${message.error.message}`));
      const result = message.result || {};
      if (result.exceptionDetails) {
        const text = result.exceptionDetails.text || 'page exception';
        return finish(reject, new Error(`Page exception: ${text}`));
      }
      return finish(resolve, result.result ? result.result.value : undefined);
    });

    socket.addEventListener('error', () => finish(reject, new Error(connectionHint(port, 'socket error'))));
  });
}

module.exports = { DEFAULT_PORT, connectionHint, evaluate, listTargets, pickTarget };
