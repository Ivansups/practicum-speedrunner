/**
 * OpenCode LLM bridge.
 *
 * Sends solver prompts to the local OpenCode CLI, so the speedrunner uses the
 * same model as the developer agent (DeepSeek) without a separate API key.
 *
 * Requires the `opencode` CLI to be installed and authenticated:
 *   opencode --version
 *   opencode models
 *
 * Environment overrides:
 *   PRACTICUM_LLM_MODEL    provider/model id (default: polza/deepseek/deepseek-v4.1-flash-1017)
 *   PRACTICUM_LLM_AGENT    OpenCode agent name (default: solver, defined in ./opencode.json)
 *   PRACTICUM_LLM_TIMEOUT  per-call timeout in milliseconds (default: 90000)
 *   PRACTICUM_NO_LLM=1     fully disable LLM calls
 */

const { execFileSync } = require('child_process');

const DEFAULT_MODEL = 'polza/deepseek/deepseek-v4.1-flash-1017';
const MODEL = process.env.PRACTICUM_LLM_MODEL || DEFAULT_MODEL;
const AGENT = process.env.PRACTICUM_LLM_AGENT || 'solver';
const TIMEOUT_MS = Number(process.env.PRACTICUM_LLM_TIMEOUT || 90000);
const MAX_PROMPT_CHARS = 120000;

let availability = null;

function isEnabled() {
  return process.env.PRACTICUM_NO_LLM !== '1';
}

/** Cached check that the OpenCode CLI is callable. */
function checkAvailability() {
  if (availability) return availability;

  if (!isEnabled()) {
    availability = { ok: false, reason: 'disabled via PRACTICUM_NO_LLM=1' };
    return availability;
  }

  try {
    const version = execFileSync('opencode', ['--version'], {
      encoding: 'utf8',
      timeout: 20000,
    }).trim();
    availability = { ok: true, version, model: MODEL, agent: AGENT };
  } catch (err) {
    availability = {
      ok: false,
      reason: err.code === 'ENOENT' ? 'opencode CLI not found in PATH' : err.message,
    };
  }
  return availability;
}

/** Collects assistant text parts from `opencode run --format json` NDJSON output. */
function parseNdjson(raw) {
  const texts = [];
  let sessionID;
  for (const line of String(raw).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    let event;
    try {
      event = JSON.parse(trimmed);
    } catch (err) {
      continue;
    }
    sessionID = event.sessionID || sessionID;
    if (event.type === 'text' && event.part && typeof event.part.text === 'string') {
      texts.push(event.part.text);
    }
  }
  return { text: texts.join('\n').trim(), sessionID };
}

/** Extracts the first JSON object/array from a possibly fenced model answer. */
function extractJson(text) {
  if (!text) return null;
  const cleaned = text.replace(/```(?:json)?/gi, '').trim();

  try {
    return JSON.parse(cleaned);
  } catch (err) {
    // fall through to balanced-brace scan
  }

  const start = cleaned.search(/[[{]/);
  if (start === -1) return null;

  const openChar = cleaned[start];
  const closeChar = openChar === '{' ? '}' : ']';
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(cleaned.slice(start, i + 1));
        } catch (err) {
          return null;
        }
      }
    }
  }
  return null;
}

/**
 * Sends a prompt to OpenCode and returns the raw assistant text.
 * Never throws: failures are reported as { ok: false, error }.
 */
function askText(prompt, options = {}) {
  const started = Date.now();
  const status = checkAvailability();
  if (!status.ok) {
    return { ok: false, error: status.reason, durationMs: 0, model: MODEL };
  }

  const text = String(prompt || '').slice(0, MAX_PROMPT_CHARS);
  if (!text.trim()) return { ok: false, error: 'empty prompt', durationMs: 0, model: MODEL };

  const args = ['run', '--agent', AGENT, '--format', 'json'];
  const model = options.model || MODEL;
  if (model) args.push('--model', model);
  args.push(text);

  try {
    const raw = execFileSync('opencode', args, {
      cwd: __dirname,
      encoding: 'utf8',
      timeout: options.timeoutMs || TIMEOUT_MS,
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });
    const parsed = parseNdjson(raw);
    return {
      ok: !!parsed.text,
      text: parsed.text,
      error: parsed.text ? null : 'empty model response',
      sessionID: parsed.sessionID,
      durationMs: Date.now() - started,
      model,
    };
  } catch (err) {
    const stderr = err.stderr ? String(err.stderr).trim() : '';
    return {
      ok: false,
      error: err.killed ? 'timeout' : stderr ? stderr.slice(0, 400) : err.message,
      durationMs: Date.now() - started,
      model,
    };
  }
}

/** Sends a prompt and parses the answer as JSON. */
function askJson(prompt, options = {}) {
  const res = askText(prompt, options);
  if (!res.ok) return res;
  const data = extractJson(res.text);
  if (!data) return { ...res, ok: false, error: 'model did not return JSON' };
  return { ...res, ok: true, data };
}

function describeConfig() {
  return { model: MODEL, agent: AGENT, timeoutMs: TIMEOUT_MS, enabled: isEnabled() };
}

function hasGeneratorNote(content) {
  return /(?:generated (?:by|with)|сгенерирован[оаы]? (?:с помощью|нейросетью|ИИ)|(?:\/\/|\/\*|<!--|#)\s*(?:AI\b|ИИ|ChatGPT|DeepSeek|OpenCode|Codex|LLM\b))/i.test(content);
}

module.exports = { hasGeneratorNote, askText, askJson, checkAvailability, describeConfig, extractJson, isEnabled, MODEL };

if (require.main === module) {
  const status = checkAvailability();
  console.log('OpenCode LLM bridge');
  console.log(JSON.stringify({ config: describeConfig(), status }, null, 2));

  if (!status.ok) process.exit(1);
  if (process.argv.includes('--check')) {
    const res = askJson('Return only this JSON: {"ok": true, "pong": "speedrunner"}');
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exit(1);
  }
}
