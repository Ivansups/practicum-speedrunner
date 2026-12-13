/**
 * Project lesson automation.
 *
 * When the speedrunner reaches a lesson that belongs to a project, it
 *  - collects the assignment text and the checklist from the lesson pages,
 *  - runs the project pipeline (checklist review, git push, platform autotests,
 *    archive, submission),
 *  - returns control to the lesson loop.
 *
 * Files are written directly in the git working tree of the project: the
 * pipeline does not copy the project anywhere else.
 *
 * Ordering rule: the sprint module (all topic lessons) is completed first.
 * The project pipeline starts only on the project submission lesson, which the
 * platform places at the end of the module, and never before the topics.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const projects = require('./projects');
const runner = require('./runner');

const WORK_DIR = path.join(__dirname, 'work');

function pageKey(url) {
  try {
    const parsed = new URL(url);
    if (parsed.origin === 'https://practicum.yandex.ru') return parsed.pathname.replace(/\/$/, '');
  } catch {}
  return null;
}

function topicKey(url) {
  return pageKey(url)?.split('/lessons/')[0];
}

function matchProject(url) {
  const key = pageKey(url);
  if (!key) return null;
  for (const [name, spec] of Object.entries(projects.loadProjects())) {
    if (key === pageKey(spec.submitUrl)) return { ...spec, name };
  }
  return null;
}

function readLesson() {
  return runner.runInMain(`() => {
    const body = document.querySelector('.lesson__homework, .lesson__theory') ||
      document.querySelector('.lesson__content, article, main') || document.body;
    const links = Array.from(document.querySelectorAll('a[href]'))
      .map(a => ({title: (a.innerText || a.textContent || "").trim(), href: a.href}))
      .filter(a => a.href.includes('/lessons/'));
    return { url: location.href, links, text: body.innerText.trim().slice(0, 40000) };
  }`);
}

// Capture the preceding lessons even when the sidebar uses buttons instead of links.
function rememberLesson(state, notes) {
  const title = [state.lessonName, state.heading, state.title].find(t =>
    /^(проектная работа|чек[- ]?лист)/i.test(t || ''));
  if (!title || !pageKey(state.url)?.includes('/lessons/')) return;
  const kind = /^чек/i.test(title) ? 'checklist' : 'assignment';
  const page = readLesson();
  if (pageKey(page?.url) !== pageKey(state.url) || !page.text || page.text.length < 100) return;
  const topic = topicKey(state.url);
  notes[topic] ||= {};
  notes[topic][kind] = page;
}

function navigate(url) {
  if (!pageKey(url)) throw new Error('Invalid lesson URL');
  execFileSync('osascript', ['-e', 'on run argv\nset dest to item 1 of argv\ntell application "Google Chrome" to set URL of active tab of front window to dest\nend run', url]);
  for (let i = 0; i < 30; i++) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
    const page = readLesson();
    if (pageKey(page?.url) === pageKey(url) && page.text?.length > 100) return page;
  }
  throw new Error('Lesson did not load: ' + url);
}

function requirementsPath(project) {
  return path.join(WORK_DIR, `project-requirements-${project.name}.md`);
}

function readRequirements(project, file = process.env.PROJECT_REQUIREMENTS || requirementsPath(project)) {
  if (!fs.existsSync(file)) {
    throw new Error('Нет требований проекта. Пройдите уроки задания и чек-листа через npm start или задайте PROJECT_REQUIREMENTS.');
  }
  const text = fs.readFileSync(file, 'utf8').trim();
  if (!text) throw new Error('Файл требований пуст: ' + file);
  return text;
}

function collectRequirements(project, notes = {}) {
  const submit = readLesson();
  if (!submit?.text || matchProject(submit.url)?.name !== project.name) return null;
  const topic = topicKey(submit.url);
  const parts = ['# ' + project.title];
  let moved = false;
  try {
    for (const [kind, label, pattern] of [
      ['assignment', 'Задание', /^проектная работа/i],
      ['checklist', 'Чек-лист', /^чек[- ]?лист/i],
    ]) {
      let page = notes[topic]?.[kind];
      const url = project[kind + 'Url'] || submit.links.find(a =>
        pattern.test(a.title) && topicKey(a.href) === topic && pageKey(a.href) !== pageKey(submit.url))?.href;
      if (!page && url) {
        if (topicKey(url) !== topic) throw new Error('Unexpected project lesson');
        moved = true;
        page = navigate(url);
      }
      if (!page?.text?.trim()) {
        throw new Error('Не удалось получить «' + label + '». Откройте урок задания или укажите ' + kind + 'Url в projects.json.');
      }
      parts.push('## ' + label, page.url, page.text);
    }
  } finally {
    if (moved) navigate(submit.url);
  }
  parts.push('## Сдача', submit.url, submit.text);
  fs.mkdirSync(WORK_DIR, { recursive: true });
  const target = requirementsPath(project);
  fs.writeFileSync(target, parts.join('\n\n'));
  return target;
}

/** Ensures the git working tree exists, cloning it once when needed. */
function ensureRepo(project, log) {
  const repo = path.resolve(
    process.env.PROJECT_REPO || path.join(__dirname, project.repo || path.join('..', project.name))
  );
  if (fs.existsSync(path.join(repo, '.git'))) return true;

  const slug = project.repoSlug || null;
  try {
    const user = slug ? slug.split("/")[0] : execFileSync('gh', ['api', 'user', '--jq', '.login'], { encoding: 'utf8' }).trim();
    execFileSync('gh', ['repo', 'clone', slug || `${user}/${project.name}`, repo], {
      stdio: 'inherit',
      timeout: 240000,
    });
    log(`  -> Git: cloned ${user}/${project.name}`);
    return true;
  } catch (err) {
    log(`  -> Git: cannot clone ${project.name}`);
    return false;
  }
}

/**
 * Runs the full project pipeline in a child process so its output is streamed
 * into the speedrunner log.
 * Returns the child exit code (0 means the work was submitted).
 */
function runProjectFlow(project, { requirements, resume }) {
  const log = console.log;
  if (!resume && !ensureRepo(project, log)) {
    log('  -> Project repository is not available, skipping the project');
    return 1;
  }

  const args = [path.join(__dirname, 'project.js'), '--project', project.name];
  if (resume) args.push('--resume-review');
  log(`  -> Pipeline: node project.js --project ${project.name}`);
  const result = spawnSync(process.execPath, args, {
    cwd: __dirname,
    stdio: 'inherit',
    env: { ...process.env, PROJECT_REQUIREMENTS: requirements || process.env.PROJECT_REQUIREMENTS || '' },
  });
  if (result.error) {
    log(`  -> Pipeline error: ${result.error.message}`);
    return 1;
  }
  return typeof result.status === 'number' ? result.status : 1;
}

module.exports = { readRequirements, pageKey, matchProject, rememberLesson, collectRequirements, runProjectFlow };
