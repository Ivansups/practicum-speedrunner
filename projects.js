/**
 * Project registry and detection.
 *
 * Projects live in ./projects.json. The launcher and the project runner use the
 * same detection rules so that opening the submission lesson is enough to pick
 * the right mode.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const CONFIG_PATH = path.join(__dirname, 'projects.json');

function loadProjects() {
  return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
}

function chromeUrl(scope = 'front window') {
  try {
    return execFileSync(
      'osascript',
      ['-e', `tell application "Google Chrome" to get URL of active tab of ${scope}`],
      { encoding: 'utf8', timeout: 15000 }
    ).trim();
  } catch (err) {
    return '';
  }
}

/** Returns a Practicum URL even when another Chrome window is in front. */
function practicumUrl() {
  const front = chromeUrl();
  if (/practicum\.yandex\.ru/i.test(front)) return front;

  try {
    const all = execFileSync(
      'osascript',
      [
        '-e',
        'tell application "Google Chrome"\nset out to ""\nrepeat with w from 1 to (count of windows)\nset out to out & (URL of active tab of window w) & linefeed\nend repeat\nreturn out\nend tell',
      ],
      { encoding: 'utf8', timeout: 15000 }
    );
    const match = all.split('\n').map((line) => line.trim()).find((line) => /practicum\.yandex\.ru/i.test(line));
    if (match) return match;
  } catch (err) {
    return front;
  }

  return front;
}

/** Reads the visible heading of the active tab, if the JS bridge is available. */
function activePageTitle() {
  try {
    const { runInMain } = require('./runner');
    const result = runInMain(
      `() => (document.querySelector("h1")?.innerText || document.title || "").trim()`,
      4
    );
    return typeof result === 'string' ? result : '';
  } catch (err) {
    return '';
  }
}

function byLesson(projects, url) {
  if (!url) return null;
  for (const [name, config] of Object.entries(projects)) {
    if (config.lessonId && url.includes(config.lessonId)) return { name, ...config };
  }
  return null;
}

function byTitle(projects, title) {
  if (!title) return null;
  for (const [name, config] of Object.entries(projects)) {
    if (config.title && title.includes(config.title)) return { name, ...config };
  }
  return null;
}

/**
 * Resolves the project to work on.
 *
 * Order: explicit name -> active lesson id -> active page heading.
 */
function detectProject(explicit) {
  const projects = loadProjects();

  if (explicit) {
    if (!projects[explicit]) {
      throw new Error(`Unknown project "${explicit}". Available: ${Object.keys(projects).join(', ')}`);
    }
    return { name: explicit, ...projects[explicit] };
  }

  const url = practicumUrl();
  const fromUrl = byLesson(projects, url);
  if (fromUrl) return fromUrl;

  const fromTitle = byTitle(projects, activePageTitle());
  if (fromTitle) return fromTitle;

  return null;
}

module.exports = {
  CONFIG_PATH,
  loadProjects,
  practicumUrl,
  activePageTitle,
  detectProject,
};
