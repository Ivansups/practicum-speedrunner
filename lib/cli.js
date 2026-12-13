'use strict';

const DEFAULTS = Object.freeze({
  help: false,
  inspect: false,
  status: false,
  yes: false,
  cdpPort: 9222,
  idleDelayMs: 700,
  sound: true,
  maxSteps: 800,
  idleLimit: 25,
  debounceMinMs: 5000,
  debounceMaxMs: 15000,
  click: null,
  url: null,
});

const USAGE = `Yandex Practicum Speedrunner

Usage: node speedrun.js [options]

Options:
  --inspect              Print the current page state and interactive elements as JSON, then exit
  --status               Print solved/unsolved lessons of the sprint in the sidebar, then exit
  --click=<n>            Click element n from the --inspect element table
  --url=<url>            Open this URL in the active Chrome tab before starting
  --debounce=<ms|a-b>    Pause before solving a task (default: 5000-15000)
  --max-steps=<n>        Hard cap on loop iterations (default: 800)
  --idle-limit=<n>       Stop after n iterations without progress (default: 25)
  --cdp-port=<n>         Chrome DevTools port for the Windows transport (default: 9222)
  --no-sound             Do not play the completion chime
  -y, --yes              Non-interactive run, no prompts
  -h, --help             Show this help

Environment (CLI flags win over these):
  SPEEDRUN_PACE          human | fast  (fast zeroes the pauses that only look
                         human; default: human)
  SPEEDRUN_DEBOUNCE      0 | <ms> | <min>-<max> | off  (default: 5000-15000)
  SPEEDRUN_MAX_STEPS     Hard cap on loop iterations
  SPEEDRUN_IDLE_LIMIT    Stop after n iterations without progress
  SPEEDRUN_SOUND         0/1
  SPEEDRUN_CDP_PORT      Chrome DevTools port for Windows (default: 9222)
  SPEEDRUN_IDLE_DELAY    Pause between idle retries in ms (default: 700, grows to 3 s)
  SPEEDRUN_URL           Open this URL in the active Chrome tab before starting
`;

function usage() {
  return USAGE;
}

function parseInteger(raw, flag, min) {
  if (!/^\d+$/.test(raw)) {
    throw new Error(`${flag} expects an integer, got "${raw}"`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min) {
    throw new Error(`${flag} must be an integer >= ${min}, got "${raw}"`);
  }
  return value;
}

function parseDebounce(raw, label = '--debounce') {
  const [minRaw, maxRaw] = raw.split('-');
  const min = parseInteger(minRaw, label, 0);
  if (maxRaw === undefined) {
    return { debounceMinMs: min, debounceMaxMs: min };
  }
  const max = parseInteger(maxRaw, label, 0);
  if (min > max) {
    throw new Error(`${label} range is inverted: ${min} > ${max}`);
  }
  return { debounceMinMs: min, debounceMaxMs: max };
}

function parseUrl(raw) {
  if (!/^https?:\/\//.test(raw)) {
    throw new Error('--url must start with http:// or https://');
  }
  return raw;
}

function parseSound(raw) {
  if (/^(0|false|off|no)$/i.test(raw)) return false;
  if (/^(1|true|on|yes)$/i.test(raw)) return true;
  throw new Error(`SPEEDRUN_SOUND expects 0/1, got "${raw}"`);
}

/**
 * Environment configuration, so an agent can shorten the invocation:
 *   SPEEDRUN_DEBOUNCE=0            solve immediately
 *   SPEEDRUN_DEBOUNCE=3000         fixed 3s pause before each coding task
 *   SPEEDRUN_DEBOUNCE=2000-4000    random range
 *   SPEEDRUN_DEBOUNCE unset        default random 5000-15000
 * CLI flags always win over the environment.
 */
function parseEnv(env = process.env) {
  const out = {};

  const debounce = env.SPEEDRUN_DEBOUNCE;
  if (debounce !== undefined && debounce.trim() !== '') {
    const normalized = /^(off|none)$/i.test(debounce.trim()) ? '0' : debounce.trim();
    Object.assign(out, parseDebounce(normalized, 'SPEEDRUN_DEBOUNCE'));
  }

  if (env.SPEEDRUN_MAX_STEPS) {
    out.maxSteps = parseInteger(env.SPEEDRUN_MAX_STEPS, 'SPEEDRUN_MAX_STEPS', 1);
  }
  if (env.SPEEDRUN_IDLE_LIMIT) {
    out.idleLimit = parseInteger(env.SPEEDRUN_IDLE_LIMIT, 'SPEEDRUN_IDLE_LIMIT', 1);
  }
  if (env.SPEEDRUN_SOUND) {
    out.sound = parseSound(env.SPEEDRUN_SOUND);
  }
  if (env.SPEEDRUN_CDP_PORT) {
    out.cdpPort = parseInteger(env.SPEEDRUN_CDP_PORT, 'SPEEDRUN_CDP_PORT', 1);
  }
  if (env.SPEEDRUN_IDLE_DELAY) {
    out.idleDelayMs = parseInteger(env.SPEEDRUN_IDLE_DELAY, 'SPEEDRUN_IDLE_DELAY', 0);
  }
  if (env.SPEEDRUN_URL) {
    out.url = parseUrl(env.SPEEDRUN_URL);
  }

  return out;
}

function parseArgs(argv, env = process.env) {
  const opts = { ...DEFAULTS, ...parseEnv(env) };

  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--inspect') {
      opts.inspect = true;
    } else if (arg === '--status') {
      opts.status = true;
    } else if (arg === '-y' || arg === '--yes') {
      opts.yes = true;
    } else if (arg === '--no-sound') {
      opts.sound = false;
    } else if (arg.startsWith('--debounce=')) {
      Object.assign(opts, parseDebounce(arg.slice('--debounce='.length)));
    } else if (arg.startsWith('--click=')) {
      opts.click = parseInteger(arg.slice('--click='.length), '--click', 1);
    } else if (arg.startsWith('--cdp-port=')) {
      opts.cdpPort = parseInteger(arg.slice('--cdp-port='.length), '--cdp-port', 1);
    } else if (arg.startsWith('--max-steps=')) {
      opts.maxSteps = parseInteger(arg.slice('--max-steps='.length), '--max-steps', 1);
    } else if (arg.startsWith('--idle-limit=')) {
      opts.idleLimit = parseInteger(arg.slice('--idle-limit='.length), '--idle-limit', 1);
    } else if (arg.startsWith('--url=')) {
      opts.url = parseUrl(arg.slice('--url='.length));
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return opts;
}

module.exports = { parseArgs, parseEnv, usage, DEFAULTS };
