'use strict';

const DEFAULTS = Object.freeze({
  help: false,
  inspect: false,
  yes: false,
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
  --click=<n>            Click element n from the --inspect element table
  --url=<url>            Open this URL in the active Chrome tab before starting
  --debounce=<ms|a-b>    Random delay before solving a task (default: 5000-15000)
  --max-steps=<n>        Hard cap on loop iterations (default: 800)
  --idle-limit=<n>       Stop after n iterations without progress (default: 25)
  --no-sound             Do not play the completion chime
  -y, --yes              Non-interactive run, no prompts
  -h, --help             Show this help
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

function parseDebounce(raw) {
  const [minRaw, maxRaw] = raw.split('-');
  const min = parseInteger(minRaw, '--debounce', 0);
  if (maxRaw === undefined) {
    return { debounceMinMs: min, debounceMaxMs: min };
  }
  const max = parseInteger(maxRaw, '--debounce', 0);
  if (min > max) {
    throw new Error(`--debounce range is inverted: ${min} > ${max}`);
  }
  return { debounceMinMs: min, debounceMaxMs: max };
}

function parseUrl(raw) {
  if (!/^https?:\/\//.test(raw)) {
    throw new Error('--url must start with http:// or https://');
  }
  return raw;
}

function parseArgs(argv) {
  const opts = { ...DEFAULTS };

  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--inspect') {
      opts.inspect = true;
    } else if (arg === '-y' || arg === '--yes') {
      opts.yes = true;
    } else if (arg === '--no-sound') {
      opts.sound = false;
    } else if (arg.startsWith('--debounce=')) {
      Object.assign(opts, parseDebounce(arg.slice('--debounce='.length)));
    } else if (arg.startsWith('--click=')) {
      opts.click = parseInteger(arg.slice('--click='.length), '--click', 1);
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

module.exports = { parseArgs, usage, DEFAULTS };
