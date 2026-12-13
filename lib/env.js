'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Parses a minimal .env file: KEY=VALUE lines, # comments, optional quotes.
 * Unknown or malformed lines are ignored on purpose — a broken .env must not
 * prevent the tool from starting.
 */
function parseEnvFile(text) {
  const out = {};
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;

    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = line.slice(eq + 1).trim();
    const quoted =
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"));
    if (quoted && value.length >= 2) value = value.slice(1, -1);
    out[key] = value;
  }
  return out;
}

/**
 * Applies `<dir>/.env` to the given environment object.
 * Real environment variables win: the file only fills the gaps.
 */
function applyEnvFile(dir, env = process.env, readFile = fs.readFileSync) {
  let text;
  try {
    text = readFile(path.join(dir, '.env'), 'utf8');
  } catch {
    return {};
  }

  const parsed = parseEnvFile(text);
  for (const [key, value] of Object.entries(parsed)) {
    if (env[key] === undefined) env[key] = value;
  }
  return parsed;
}

module.exports = { applyEnvFile, parseEnvFile };
