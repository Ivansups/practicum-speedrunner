#!/usr/bin/env node
/**
 * Yandex Practicum Automated Speedrunner
 * Solves coding tasks via Monaco + Redux sync, skips/answers quizzes,
 * closes feedback / rating modals, expands theory, advances lessons,
 * and plays an audio alert on sprint completion.
 *
 * The flow below is platform-independent: only the adapter (lib/platform)
 * knows how to reach Chrome — AppleScript on macOS, DevTools protocol on Windows.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { setTimeout: delay } = require('node:timers/promises');

const { parseArgs, usage } = require('./lib/cli.js');
const { applyEnvFile } = require('./lib/env.js');
const { chooseAction, ACTIONS, isLoadingShell } = require('./lib/decide.js');
const { nextLessonHref, lessonIdFromHref } = require('./lib/roadmap.js');
const { timing } = require('./lib/timing.js');
const { createModuleRun } = require('./module-run');
const { createPlatform } = require('./lib/platform/index.js');

const LOG_PATH = path.join(__dirname, 'run.log');

// How many idle rounds on the same task before the run steps over that lesson.
// The platform does not always accept a task (inert "Проверить"), and one such
// task used to stop the whole sprint.
const STUCK_TASK_LIMIT = 2;

let logStream = null;

function log(message = '') {
  console.log(message);
  try {
    if (!logStream) logStream = fs.createWriteStream(LOG_PATH, { flags: 'a' });
    logStream.write(`${new Date().toISOString()} ${message}\n`);
  } catch {
    // Logging must never break the run itself.
  }
}

function debounceDelay(opts) {
  const { debounceMinMs: min, debounceMaxMs: max } = opts;
  if (max <= min) return min;
  return min + Math.floor(Math.random() * (max - min + 1));
}

async function waitDebounce(taskId, seen, opts) {
  if (!taskId || seen.has(taskId)) return;
  const ms = debounceDelay(opts);
  if (ms > 0) log(`  -> Debounce ${(ms / 1000).toFixed(1)}s before task ${taskId}`);
  await delay(ms);
  seen.add(taskId);
}

function getPageState(platform) {
  return platform.evalPage(`() => {
    // 1. Check for 403 error page
    const bodyText = document.body?.innerText || '';
    if (bodyText.includes('Кажется, у вас нет доступа') || bodyText.includes('Ошибка 403')) {
      return { is403: true, url: window.location.href };
    }

    // 2. Discover React Redux Store via fiber traversal
    const trainerEl = document.querySelector('.trainer');
    let store = null;
    const findStore = (node) => {
      if (!node) return null;
      for (const k of Object.keys(node)) {
        if (k.startsWith('__reactFiber$')) {
          let f = node[k];
          while (f) {
            if (f.memoizedProps?.store) return f.memoizedProps.store;
            f = f.return;
          }
        }
      }
      return null;
    };
    store = findStore(trainerEl) || findStore(document.querySelector('#root')) || findStore(document.body);

    const s = store?.getState();
    const tr = s?.trainerReducer;
    const tp = s?.topicProgressReducer?.topicProgress;
    const task = tr?.task;

    // 3. Inspect DOM buttons and interactive elements
    const unexpanded = document.querySelectorAll('.content-expander:not(.content-expander_expanded) button');
    const solBtn = document.querySelector('.trainer-footer__solution-button');
    const checkBtn = document.querySelector('.trainer-footer__check-button');
    const nextLessonBtn = document.querySelector('.next-lesson-control__button');
    const closeTheoryBtn = document.querySelector('.theory-panel__theory-close-button');
    const goToTaskBtn = Array.from(document.querySelectorAll('button, a')).find(b => {
      const t = b.innerText?.trim();
      return t === 'Перейти к заданию' || t === 'Начать урок';
    });
    const quiz = Array.from(document.querySelectorAll('.quiz')).find(q => q.getClientRects().length && !q.classList.contains('quiz_answered'));

    // 4. Feedback / rating modal check ("Оцените урок", NPS, feedback)
    // Scoped to a dialog container so the theory panel close button is never hit.
    const feedbackModal = document.querySelector('.modal, .dialog, [role=dialog], [class*=feedback], [class*=rating-modal]');
    const skipFeedbackBtn = feedbackModal && Array.from(feedbackModal.querySelectorAll('button')).find(b => {
      const t = b.innerText?.trim();
      return t === 'Пропустить' || t === 'Позже' || t === 'Не сейчас' || t === 'Закрыть';
    });

    return {
      is403: false,
      url: window.location.href,
      title: document.title,
      hasStartButton: !location.pathname.includes('/lessons/') &&
        Array.from(document.querySelectorAll('button, a')).some(el => /^(Начать модуль|Начать спринт|Продолжить обучение|Начать обучение|Начать)$/.test(el.innerText?.trim())),
      outline: bodyText.split('Мои курсы')[0].slice(0, 5000),
      nextSprint: /следующ.*спринт|начать спринт/i.test(nextLessonBtn?.innerText || ''),
      heading: document.querySelector('h1')?.innerText?.trim(),
      submissionPanel: /сдача проектной работы|отправка задания/i.test(document.querySelector('.lesson__homework')?.innerText || ''),
      hasEditor: !!document.querySelector('.trainer-editor__code-editor'),
      hasStore: !!store,
      hasTask: !!task,
      sprintId: tp?.sprint?.id,
      sprintNumber: tp?.sprint?.number,
      courseName: tp?.course?.name,
      currentTopicPos: tp?.course?.current_topic_position,
      topicsCount: tp?.course?.topics_count,
      topicName: tp?.topic?.name,
      topicSolved: tp?.topic?.solved,
      lessonName: tr?.lesson?.name,
      taskId: task?.id,
      taskTitle: task?.title,
      taskSolved: task?.solved,
      hasAnswerPanes: !!(task?.answer_panes && task.answer_panes.length > 0),
      answerPanesCount: task?.answer_panes?.length || 0,
      unexpandedCount: unexpanded.length,
      solBtnVisible: solBtn ? solBtn.offsetParent !== null : false,
      solBtnText: solBtn?.innerText?.trim(),
      checkBtnVisible: checkBtn ? checkBtn.offsetParent !== null : false,
      nextLessonBtnVisible: nextLessonBtn ? nextLessonBtn.offsetParent !== null : false,
      closeTheoryBtnVisible: closeTheoryBtn ? closeTheoryBtn.offsetParent !== null : false,
      hasGoToTaskBtn: !!(goToTaskBtn && goToTaskBtn.offsetParent !== null),
      hasQuiz: !!quiz,
      quizAnswered: (() => { const qs = Array.from(document.querySelectorAll('.quiz')); return qs.length > 0 && qs.every(q => q.classList.contains('quiz_answered')); })(),
      hasFeedbackModal: !!(feedbackModal && feedbackModal.offsetParent !== null),
      hasSkipFeedbackBtn: !!(skipFeedbackBtn && skipFeedbackBtn.offsetParent !== null)
    };
  }`);
}

function solveCodeTask(platform) {
  return platform.evalPage(`() => {
    const el = document.querySelector('.trainer');
    let store = null;
    for (const k of Object.keys(el || {})) {
      if (k.startsWith('__reactFiber$')) {
        let f = el[k];
        while (f) {
          if (f.memoizedProps?.store) {
            store = f.memoizedProps.store;
            break;
          }
          f = f.return;
        }
      }
    }
    const s = store?.getState()?.trainerReducer;
    const t = s?.task;
    if (!t || !t.answer_panes) return { error: 'No task answer panes' };

    // Update Monaco editor models
    const models = window.monaco?.editor?.getModels() || [];
    for (const p of t.answer_panes) {
      const m = models.find(mod => mod.uri.toString().endsWith(p.name) || mod.uri.toString().endsWith('/' + p.name));
      if (m && p.content) {
        m.setValue(p.content);
      }
    }

    // Sync Redux panes state for Feynman test server
    const editorNodes = Array.from(document.querySelectorAll('.trainer-editor__code-editor'));
    for (const node of editorNodes) {
      let f = node[Object.keys(node).find(k => k.startsWith('__reactFiber$'))];
      while (f) {
        if (f.memoizedProps?.setPanes) {
          f.memoizedProps.setPanes(t.answer_panes);
          break;
        }
        f = f.return;
      }
    }

    // Click verify/check button
    const checkBtn = document.querySelector('.trainer-footer__check-button');
    if (checkBtn && !checkBtn.disabled) {
      checkBtn.click();
    }

    return { taskId: t.id, panesCount: t.answer_panes.length };
  }`);
}

function handleQuiz(platform) {
  return platform.evalPage(`() => {
    const quiz = Array.from(document.querySelectorAll('.quiz')).find(q => !q.classList.contains('quiz_answered')) || document.querySelector('.quiz');
    if (!quiz) return { hasQuiz: false };

    // Surveys / multi-question quizzes: answer every radio group
    const radios = Array.from(quiz.querySelectorAll('input[type=radio], input[type=checkbox]'));
    if (radios.length > 1) {
      const buckets = new Map();
      for (const r of radios) {
        const key = r.name || r.closest('.quiz-form, [class*=quiz-form]') || r.closest('fieldset') || 'one';
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(r);
      }
      const keys = Array.from(buckets.keys());
      if (keys.length > 1) {
        for (const k of keys) {
          const group = buckets.get(k);
          if (!group.some(r => r.checked) && group[0]) group[0].click();
        }
        const moveOn = quiz.querySelector('.quiz__move-on, button[type=submit], .quiz__submit, button');
        if (moveOn && !moveOn.disabled) {
          moveOn.click();
          return { action: 'quiz_survey_submitted', groups: keys.length };
        }
        return { action: 'quiz_survey_submit_disabled', groups: keys.length };
      }
    }

    const options = Array.from(quiz.querySelectorAll('.quiz__option, .quiz__item, label, [class*=option], [class*=item]'));
    let fiber = quiz[Object.keys(quiz).find(k => k.startsWith('__reactFiber$'))];
    let correctIdx = null;
    while (fiber) {
      const p = fiber.memoizedProps;
      if (p?.quiz?.options || p?.question?.options || p?.options) {
        const opts = p.quiz?.options || p.question?.options || p.options;
        const correct = opts.find(o => o.is_correct || o.correct);
        if (correct) {
          correctIdx = opts.indexOf(correct);
          break;
        }
      }
      fiber = fiber.return;
    }

    if (correctIdx !== null && options[correctIdx]) {
      options[correctIdx].click();
    } else if (options.length > 0) {
      options[0].click();
    }

    const submit = quiz.querySelector('.quiz__move-on, button[type=submit], .quiz__submit, button');
    if (submit) {
      if (submit.disabled) {
        const firstRadio = quiz.querySelector('input[type=radio], input[type=checkbox]');
        if (firstRadio) firstRadio.click();
        if (submit.disabled) return { action: 'quiz_submit_disabled' };
      }
      submit.click();
      return { action: 'quiz_submitted' };
    }

    return { action: 'quiz_no_submit' };
  }`);
}

/**
 * Reads the sprint roadmap from the sidebar (available on /learn/ pages) with
 * the ids needed to rebuild a trainer URL for the next lesson.
 */
function collectLessonLinks(platform) {
  return platform.evalPage(`() => {
    const words = ['Вперёд', 'Назад', 'Далее'];
    const links = Array.from(document.querySelectorAll('a[href*="/lessons/"]')).map(a => ({
      title: (a.getAttribute('title') || a.textContent || '').replace(/[\\s]+/g, ' ').trim(),
      href: a.getAttribute('href') || '',
      solved: (a.className || '').toString().includes('solved')
    })).filter(l => l.href && !words.includes(l.title));
    return { links };
  }`);
}

/**
 * Ids of the current course/sprint/topic and the course slug, so a roadmap URL
 * can be built from a trainer page (trainer pages do not render the sidebar).
 */
function courseIds(platform) {
  return platform.evalPage(`() => {
    const el = document.querySelector('.trainer');
    let store = null;
    for (const k of Object.keys(el || document.querySelector('#root') || {})) {
      if (k.startsWith('__reactFiber$')) {
        let f = (el || document.querySelector('#root'))[k];
        while (f) { if (f.memoizedProps?.store) { store = f.memoizedProps.store; break; } f = f.return; }
      }
    }
    const tp = store?.getState()?.topicProgressReducer?.topicProgress;
    const parts = location.pathname.split('/').filter(Boolean);
    const slug = parts[0] === 'trainer' || parts[0] === 'learn' ? parts[1] || '' : '';
    return {
      slug,
      courseId: tp?.course?.id || '',
      sprintId: tp?.sprint?.id || '',
      topicId: tp?.topic?.id || ''
    };
  }`);
}

/**
 * Moves to the next lesson of the roadmap. Used when a task never verifies:
 * the lesson stays unsolved (it is reported in the log) instead of the whole
 * run standing still on one task.
 */
async function skipToNextLesson(platform, state) {
  const ids = await courseIds(platform);
  if (!ids || ids.error || !ids.courseId || !ids.sprintId || !ids.topicId) return null;

  const roadmapUrl = `https://practicum.yandex.ru/learn/${ids.slug}/courses/${ids.courseId}/sprints/${ids.sprintId}/topics/${ids.topicId}/`;
  // The reader lists every lesson of the sprint in its sidebar; the topic page
  // alone only shows the current topic.
  const lessonId = lessonIdFromHref(state.url);
  const readerUrl = lessonId
    ? `${roadmapUrl}lessons/${lessonId}/`
    : roadmapUrl;
  await platform.openUrl(readerUrl);
  await waitForReady(platform);

  const { links } = (await collectLessonLinks(platform)) || {};
  const href = nextLessonHref(links, state.url);
  const nextLessonId = lessonIdFromHref(href);
  if (!nextLessonId) return null;

  const trainerUrl = `https://practicum.yandex.ru/trainer/${ids.slug}/lesson/${nextLessonId}/`;
  await platform.openUrl(trainerUrl);
  return { trainerUrl, lessonId: nextLessonId };
}

/**
 * Waits inside the page until the SPA has booted (store or a known control
 * appeared). One bridge call: a slow or throttled tab is not hammered with
 * repeated injections while React is still hydrating.
 */
function waitForReady(platform, timeoutSec = timing().readyTimeoutSec) {
  return platform.evalPage(
    `async () => {
      const ready = () => {
        if (document.querySelector('.trainer, .theory-page, .next-lesson-control__button, .trainer-footer__check-button, .trainer-footer__solution-button, .quiz, .content-expander')) return true;
        const body = document.body?.innerText || '';
        return body.includes('Кажется, у вас нет доступа') || body.includes('Ошибка 403');
      };
      if (ready()) return { ready: true, waitedMs: 0 };
      const started = Date.now();
      const deadline = started + ${timeoutSec * 1000};
      while (Date.now() < deadline) {
        await new Promise(r => setTimeout(r, ${timing().readyPollMs}));
        if (ready()) return { ready: true, waitedMs: Date.now() - started };
      }
      return { ready: false, waitedMs: Date.now() - started };
    }`,
    { timeoutMs: timeoutSec * 1000 + timing().bridgeTimeoutPadMs },
  );
}

/**
 * history.back() plus "wait until the URL actually changed", capped by
 * timing().backWaitMs. Replaces the old 2-2.5s sleep: the next step must not read
 * the page we just backed out of, or it backs up twice and skips a lesson.
 */
async function goBack(platform) {
  const before = await platform.evalPage(`() => location.href`);
  await platform.evalPage(`() => { window.history.back(); return true; }`);

  const deadline = Date.now() + timing().backWaitMs;
  while (Date.now() < deadline) {
    const current = await platform.evalPage(`() => location.href`);
    const changed = current && !current.error && (!before || before.error || current !== before);
    if (changed) return true;
    await delay(timing().advancePollMs);
  }
  return false;
}

/**
 * Polls the page until the task is verified solved or the check times out.
 * Returns false (and recovers from a 403) otherwise.
 */
async function waitForSolved(platform, timeoutSec = timing().solveTimeoutSec) {
  const res = await platform.evalPage(
    `async () => {
    const findTask = () => {
      const el = document.querySelector('.trainer');
      let store = null;
      for (const k of Object.keys(el || {})) {
        if (k.startsWith('__reactFiber$')) {
          let f = el[k];
          while (f) {
            if (f.memoizedProps?.store) { store = f.memoizedProps.store; break; }
            f = f.return;
          }
        }
      }
      return store?.getState()?.trainerReducer?.task || null;
    };
    const deadline = Date.now() + ${timeoutSec * 1000};
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, ${timing().solvePollMs}));
      const body = document.body?.innerText || '';
      if (body.includes('Кажется, у вас нет доступа') || body.includes('Ошибка 403')) {
        return { is403: true };
      }
      const task = findTask();
      const solBtn = document.querySelector('.trainer-footer__solution-button');
      if ((task && task.solved) || (solBtn && solBtn.offsetParent !== null)) {
        return { solved: true };
      }
    }
    return { solved: false };
  }`,
    { timeoutMs: timeoutSec * 1000 + timing().bridgeTimeoutPadMs },
  );

  if (!res || res.error) return { solved: false };
  if (res.is403) {
    await goBack(platform);
    return { solved: false };
  }
  if (res.solved) log('  -> Task verified solved!');
  return res;
}

/**
 * Clicks the next control and waits for the page to change.
 * The wait happens inside the page (one bridge call), not by polling from Node.
 */
async function advanceAndWait(platform, timeoutSec = timing().advanceTimeoutSec) {
  const res = await platform.evalPage(
    `async () => {
    const taskId = () => {
      const el = document.querySelector('.trainer');
      for (const k of Object.keys(el || {})) {
        if (k.startsWith('__reactFiber$')) {
          let f = el[k];
          while (f) {
            if (f.memoizedProps?.store) {
              return f.memoizedProps.store.getState()?.trainerReducer?.task?.id || '';
            }
            f = f.return;
          }
        }
      }
      return '';
    };
    const fingerprint = () => document.title + '|' + location.href + '|' + taskId();
    const before = fingerprint();
    let clickedEl = null;

    const dialog = document.querySelector('.modal, .dialog, [role=dialog], [class*=feedback], [class*=rating-modal]');
    const skipBtn = dialog && Array.from(dialog.querySelectorAll('button')).find(b => {
      const t = b.innerText?.trim();
      return t === 'Пропустить' || t === 'Позже' || t === 'Не сейчас' || t === 'Закрыть';
    });
    if (skipBtn && skipBtn.offsetParent !== null) {
      skipBtn.click();
      return { changed: true, action: 'clicked_skip_feedback' };
    }

    const solBtn = document.querySelector('.trainer-footer__solution-button');
    let action = null;
    if (solBtn && solBtn.offsetParent !== null) {
      solBtn.click();
      clickedEl = solBtn;
      action = 'clicked_solution_btn';
    } else {
      const goToTaskBtn = Array.from(document.querySelectorAll('button, a')).find(b => {
        const t = b.innerText?.trim();
        return t === 'Перейти к заданию' || t === 'Начать урок';
      });
      if (goToTaskBtn && goToTaskBtn.offsetParent !== null) {
        goToTaskBtn.click();
        clickedEl = goToTaskBtn;
        action = 'clicked_go_to_task';
      }
    }

    if (!action) {
      const closeTheoryBtn = document.querySelector('.theory-panel__theory-close-button');
      if (closeTheoryBtn && closeTheoryBtn.offsetParent !== null) {
        closeTheoryBtn.click();
        clickedEl = closeTheoryBtn;
        action = 'clicked_close_theory';
      }
    }

    if (!action) {
      const nextLessonBtn = document.querySelector('.next-lesson-control__button');
      if (nextLessonBtn && nextLessonBtn.offsetParent !== null) {
        nextLessonBtn.click();
        clickedEl = nextLessonBtn;
        action = 'clicked_next_lesson';
      }
    }

    if (!action) {
      const targetTexts = ['Далее', 'Следующий урок', 'К следующему уроку', 'Начать урок', 'Продолжить', 'Завершить урок', 'К следующей теме', 'Перейти к следующей теме', 'Завершить тему'];
      const buttons = Array.from(document.querySelectorAll('button, [role=button], a'));
      if (!location.pathname.includes('/lessons/')) {
        targetTexts.push('Начать модуль', 'Начать спринт', 'Продолжить обучение', 'Начать обучение', 'Начать');
      }
      const target = buttons.find(b => b.offsetParent !== null && targetTexts.includes(b.innerText?.trim()));
      if (target) {
        target.click();
        clickedEl = target;
        action = 'clicked_generic';
      }
    }

    if (!action) {
      const expanders = Array.from(document.querySelectorAll('.content-expander:not(.content-expander_expanded) button'))
        .filter(b => (b.innerText || '').trim().length > 0);
      if (expanders.length > 0) {
        for (const b of expanders) b.click();
        return { changed: true, action: 'expanded_content', count: expanders.length };
      }
      return { changed: false };
    }

    const deadline = Date.now() + ${timeoutSec * 1000};
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, ${timing().advancePollMs}));
      const body = document.body?.innerText || '';
      if (body.includes('Кажется, у вас нет доступа') || body.includes('Ошибка 403')) {
        return { changed: false, action, is403: true };
      }
      if (fingerprint() !== before) {
        return { changed: true, action, url: location.href };
      }
      if (clickedEl && (!clickedEl.isConnected || clickedEl.offsetParent === null)) {
        await new Promise(r => setTimeout(r, ${timing().clickSettleMs}));
        return { changed: true, action, url: location.href };
      }
    }
    return { changed: false, action };
  }`,
    { timeoutMs: timeoutSec * 1000 + timing().bridgeTimeoutPadMs },
  );

  if (!res || res.error) return { changed: false };
  if (res.is403) {
    log('    Hit 403 on advance, backing up...');
    await goBack(platform);
    return { changed: false, hit403: true };
  }
  return res;
}

/**
 * Lists visible interactive controls (the same idea as browser-use's indexed
 * element table) or clicks one of them by index. One script, one round trip.
 */
function elementsBridge(platform, action = { type: 'list' }) {
  return platform.evalPage(`() => {
    const visible = (el) => el.offsetParent !== null && !el.disabled;
    const textOf = (el) => (el.innerText || el.value || el.getAttribute('aria-label') || el.placeholder || '').replace(/[\\s]+/g, ' ').trim().slice(0, 80);
    const collect = () => Array.from(document.querySelectorAll('button, a, input, textarea, select, [role=button], [role=link], [role=tab], [role=menuitem]'))
      .filter(visible)
      .map(el => ({ el, text: textOf(el) }))
      .filter(item => item.text.length > 0);
    const action = ${JSON.stringify(action)};
    const items = collect();
    if (action.type === 'list') {
      return {
        count: items.length,
        elements: items.slice(0, 120).map((item, i) => ({
          index: i + 1,
          tag: item.el.tagName.toLowerCase(),
          text: item.text,
          href: item.el.getAttribute('href') || undefined,
          checked: item.el.checked === true ? true : undefined
        }))
      };
    }
    const target = items[action.index - 1];
    if (!target) return { error: 'No element at index ' + action.index, count: items.length };
    target.el.click();
    return { clicked: { index: action.index, tag: target.el.tagName.toLowerCase(), text: target.text }, url: window.location.href };
  }`);
}

/**
 * Solved/unsolved summary of the sprint visible in the sidebar.
 */
function sprintStatus(platform) {
  return platform.evalPage(`() => {
    const links = Array.from(document.querySelectorAll('a[href*="/learn/"]'))
      .filter(a => (a.getAttribute('href') || '').includes('/lessons/'))
      .map(a => ({
        text: (a.textContent || '').replace(/[\\s]+/g, ' ').trim(),
        href: a.getAttribute('href') || '',
        solved: (a.className || '').includes('solved')
      }));
    const NAV_WORDS = ['Вперёд', 'Назад', 'Далее'];
    const sprints = {};
    for (const l of links) {
      if (NAV_WORDS.includes(l.text)) continue;
      const id = (l.href.split('/sprints/')[1] || 'unknown').split('/')[0];
      sprints[id] = sprints[id] || { total: 0, solved: 0, unsolved: [] };
      sprints[id].total++;
      if (l.solved) {
        sprints[id].solved++;
      } else if (l.text) {
        sprints[id].unsolved.push(l.text);
      }
    }
    return { url: window.location.href, title: document.title, sprints };
  }`);
}

async function run(opts, platform) {
  log('=== Yandex Practicum Speedrunner Started ===\n');
  log(`  -> Transport: ${platform.name}`);
  const tools = platform.name === 'macos' ? require('./lesson-tools') : null;
  const next = tools && createModuleRun(require('./submission'));
  const quizAttempts = new Map();
  const llmTried = new Set();
  let idleCount = 0;
  const debouncedTasks = new Set();
  const stuck = new Map();
  const skippedLessons = [];
  let lastUrl = null;
  let lastGoodUrl = opts.url || 'https://practicum.yandex.ru/';

  for (let step = 1; step <= opts.maxSteps; step++) {
    if (tools?.stopSignal()) return tools.announceManualStop(tools.stopSignal());
    const state = await getPageState(platform);
    if (!state || state.error) {
      if (await platform.ensureWindow(lastGoodUrl)) log('  -> Chrome window restored');
      log(`[Step ${step}] Bridge error: ${state?.error || 'no response'}`);
      await delay(timing().bridgeErrorPauseMs);
      continue;
    }

    if (state.url && state.url.includes('practicum.yandex.ru')) lastGoodUrl = state.url;
    if (state.url !== lastUrl) {
      lastUrl = state.url;
      idleCount = 0;
    }

    let action = chooseAction(state);

    // A booting SPA answers with an empty shell. Wait in the page instead of
    // burning the idle budget and re-injecting into a throttled tab.
    if (isLoadingShell(state) && !state.submissionPanel && !state.hasStartButton) {
      const waited = await waitForReady(platform);
      if (waited && !waited.error && waited.ready) {
        log(`  -> Page booted in ${waited.waitedMs} ms`);
        idleCount = 0;
      } else {
        idleCount++;
        log(`  -> Still booting (${waited?.waitedMs || 0} ms), idle ${idleCount}/${opts.idleLimit}`);
        if (idleCount >= opts.idleLimit) {
          log('  -> Idle limit reached. Waiting or completed.');
          break;
        }
      }
      continue;
    }

    if (action === ACTIONS.BACK) {
      log(`[Step ${step}] 403 detected! Returning back...`);
      await goBack(platform);
      continue;
    }

    if (next) {
      const phase = next(state);
      if (phase.reader) {
        await platform.openUrl(phase.reader);
        await waitForReady(platform);
        continue;
      }
      if (phase.topic) {
        const clicked = await platform.evalPage(`() => {
          const topic = ${JSON.stringify(phase.topic)};
          const row = Array.from(document.querySelectorAll('button, a, [role=button], [class*=topic]'))
            .find(el => el.getClientRects().length && el.innerText?.trim().split('\\n')[0] === topic);
          if (!row) return false;
          row.click();
          return true;
        }`);
        if (clicked !== true) throw new Error('Не удалось открыть тему ' + phase.topic);
        await delay(2500);
        continue;
      }
      if (phase === 'wait') {
        await delay(1500);
        continue;
      }
      if (phase === 'quiz') {
        const answered = tools.answerQuestion(state, quizAttempts);
        await delay(timing().quizSettleMs);
        if (!answered) await advanceAndWait(platform);
        idleCount = 0;
        continue;
      }
      if (phase === 'complete') action = ACTIONS.DONE;
      else if (state.nextSprint) throw new Error('Завершение спринта не подтверждено');
      else if (action === ACTIONS.DONE) action = chooseAction({...state, topicSolved:false});
    }

    if (action === ACTIONS.DONE && skippedLessons.length) break;
    if (action === ACTIONS.DONE) {
      log('\n🎉🎉🎉 SPRINT COMPLETED SUCCESSFULLY! 🎉🎉🎉');
      if (opts.sound) await platform.playSound();
      return;
    }

    log(`[Step ${step}] Topic ${state.currentTopicPos || '?'}/${state.topicsCount || '?'}: «${state.topicName || state.title}», Lesson: «${state.lessonName || 'overview'}»`);

    if (action === ACTIONS.DISMISS_FEEDBACK) {
      log('  -> Feedback modal detected, dismissing...');
      await advanceAndWait(platform);
      idleCount = 0;
      continue;
    }

    if (action === ACTIONS.ADVANCE) {
      if (state.solBtnVisible) {
        log(`  -> Solution ready: "${state.solBtnText}", advancing...`);
      } else {
        log(`  -> Theory / expanders (unexpanded: ${state.unexpandedCount}), advancing...`);
      }
      await advanceAndWait(platform);
      idleCount = 0;
      continue;
    }

    if (action === ACTIONS.SOLVE) {
      await waitDebounce(state.taskId, debouncedTasks, opts);
      log(`  -> Solving coding task: ${state.taskTitle || state.title} (${state.answerPanesCount} panes)`);
      await solveCodeTask(platform);

      if ((await waitForSolved(platform)).solved) {
        await advanceAndWait(platform);
        idleCount = 0;
        continue;
      }
    }

    if (action === ACTIONS.CHECK) {
      await waitDebounce(state.taskId, debouncedTasks, opts);
      log('  -> Submitting task without author solution');
      await platform.evalPage(`() => { document.querySelector('.trainer-footer__check-button')?.click(); }`);
      if ((await waitForSolved(platform, timing().checkTimeoutSec)).solved) {
        idleCount = 0;
        continue;
      }
    }

    if (tools && (action === ACTIONS.SOLVE || action === ACTIONS.CHECK)) {
      const task = state.taskId || state.url;
      if (state.hasEditor && !llmTried.has(task)) {
        llmTried.add(task);
        const fixed = tools.autoFixTaskFromChecker();
        if ((fixed && (await waitForSolved(platform)).solved) ||
            (tools.solveCodeTaskWithLlm(state, 'No accepted reference solution') &&
             (await waitForSolved(platform)).solved)) {
          await advanceAndWait(platform);
          idleCount = 0;
          continue;
        }
      }
    }

    if (action === ACTIONS.QUIZ) {
      log('  -> Quiz detected, answering/skipping...');
      await handleQuiz(platform);
      await delay(timing().quizSettleMs);
      await advanceAndWait(platform);
      idleCount = 0;
      continue;
    }

    if (action === ACTIONS.TRY_ADVANCE || action === ACTIONS.SOLVE) {
      const adv = await advanceAndWait(platform);
      if (adv.changed) {
        idleCount = 0;
        continue;
      }
    }

    idleCount++;
    log(
      `  -> Idle ${idleCount}/${opts.idleLimit} (url: ${state.url}, task: ${state.taskId || '-'}, ` +
        `unexpanded: ${state.unexpandedCount}, quiz: ${state.hasQuiz})`,
    );

    // A task the platform refuses to verify must not block the whole sprint:
    // after STUCK_TASK_LIMIT idle rounds on the same task, walk to the next
    // lesson of the roadmap and report the skipped one.
    if (state.taskId) {
      const attempts = (stuck.get(state.taskId) || 0) + 1;
      stuck.set(state.taskId, attempts);
      if (attempts >= STUCK_TASK_LIMIT) {
        log(`  -> Task ${state.taskId} never verified after ${attempts} attempts, skipping the lesson`);
        const skipped = await skipToNextLesson(platform, state);
        if (skipped) {
          log(`  -> Skipped «${state.lessonName || state.title}», moving on: ${skipped.trainerUrl}`);
          skippedLessons.push(`${state.lessonName || state.title} (${state.taskId})`);
          idleCount = 0;
          lastUrl = null;
          continue;
        }
        log('  -> No other unsolved lesson in the roadmap, staying on the task');
      }
    }

    if (idleCount >= opts.idleLimit) {
      log('  -> Idle limit reached. Waiting or completed.');
      break;
    }
    // Back off instead of hammering a throttled tab: 700ms, 1.4s, 2.1s, ... 3s.
    await delay(Math.min(opts.idleDelayMs * idleCount, timing().idleBackoffMaxMs));
  }

  log('\n=== Speedrunner stopped without confirmed completion ===');
  process.exitCode = 1;
  if (skippedLessons.length > 0) {
    log(`\n⚠ Lessons left unsolved because the platform never verified the task (${skippedLessons.length}):`);
    for (const lesson of skippedLessons) log(`   - ${lesson}`);
  }
}

/**
 * Chrome may still be painting the page opened by --url, and then the probe
 * times out on a half-loaded document. A couple of retries covers that without
 * bringing back a fixed "human" pause.
 */
async function probeWithRetries(platform, attempts = 4, pauseMs = 1000) {
  let env = await platform.probe();
  for (let i = 1; i < attempts && !env.ok; i++) {
    await delay(pauseMs);
    env = await platform.probe();
  }
  return env;
}

async function main() {
  applyEnvFile(__dirname);

  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err.message}\n\n${usage()}`);
    process.exit(2);
  }

  if (opts.help) {
    console.log(usage());
    return;
  }

  let platform;
  try {
    platform = createPlatform({ port: opts.cdpPort });
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(2);
  }

  // Navigation needs no JavaScript permission, so it runs before the preflight:
  // a fresh chrome://newtab page would otherwise fail the bridge probe.
  if (opts.url) {
    try {
      await platform.openUrl(opts.url);
    } catch (err) {
      console.error(`Failed to open ${opts.url}: ${err.message}`);
      process.exit(1);
    }
  }

  const env = await probeWithRetries(platform);
  if (!env.ok) {
    console.error(`Preflight failed.\n${env.message}`);
    process.exit(1);
  }

  if (opts.inspect) {
    const state = await getPageState(platform);
    const interactive = await elementsBridge(platform);
    console.log(JSON.stringify({ transport: platform.name, ...state, interactive }, null, 2));
    if (!state || state.error || !interactive || interactive.error) process.exit(1);
    return;
  }

  if (opts.status) {
    const status = await sprintStatus(platform);
    console.log(JSON.stringify(status, null, 2));
    if (!status || status.error) process.exit(1);
    return;
  }

  if (opts.click) {
    const res = await elementsBridge(platform, { type: 'click', index: opts.click });
    console.log(JSON.stringify(res, null, 2));
    if (!res || res.error) process.exit(1);
    return;
  }

  const tools = platform.name === 'macos' ? require('./lesson-tools') : null;
  tools?.installStopWatcher();
  try {
    await run(opts, platform);
  } finally {
    tools?.cleanupStopWatcher();
  }
}

module.exports = { main, run, getPageState };
if (require.main === module) main().catch((err) => {
  console.error('Speedrunner error:', err.message);
  process.exit(1);
});
