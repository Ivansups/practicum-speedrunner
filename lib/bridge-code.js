'use strict';

const QUOTES = new Set(["'", '"', '`']);

/**
 * Flattens a function expression into a single line that can be injected
 * through a `javascript:` URL.
 *
 * Stripping comments with a naive line regex corrupts string literals such as
 * `'https://…'`, so comments are removed by a small quote-aware scanner.
 */
function toOneLiner(fnCode) {
  const src = String(fnCode);
  if (!src.includes('=>')) {
    throw new Error('toOneLiner expects a function expression like "() => { … }"');
  }

  let out = '';
  let quote = null;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1];

    if (quote) {
      if (ch === '\\') {
        out += ch + (next ?? '');
        i++;
        continue;
      }
      if (ch === quote) {
        quote = null;
        out += ch;
        continue;
      }
      if (ch === '\n' || ch === '\r') {
        // Newlines are illegal both in quoted strings and in a javascript: URL.
        out += '\\n';
        if (ch === '\r' && next === '\n') i++;
        continue;
      }
      out += ch;
      continue;
    }

    if (QUOTES.has(ch)) {
      quote = ch;
      out += ch;
      continue;
    }

    if (ch === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n' && src[i] !== '\r') i++;
      out += ' ';
      continue;
    }

    if (ch === '/' && next === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? src.length - 1 : end + 1;
      out += ' ';
      continue;
    }

    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      while (i + 1 < src.length && /[ \t\n\r]/.test(src[i + 1])) i++;
      out += ' ';
      continue;
    }

    out += ch;
  }

  return out.trim();
}

module.exports = { toOneLiner };
