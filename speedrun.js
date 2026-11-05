/**
 * Yandex Practicum Automated Speedrunner (Enhanced Edition)
 * Solves coding tasks via Monaco + Redux sync, skips/answers quizzes,
 * closes feedback / rating modals, expands theory, advances lessons,
 * and plays audio alerts on sprint completion.
 */

const { execSync } = require('child_process');
const { runInMain } = require('./runner.js');

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function playSound() {
  try {
    execSync('afplay /System/Library/Sounds/Glass.aiff');
  } catch (err) {
    console.error('Audio alert error:', err.message);
  }
}

function getPageState() {
  return runInMain(`() => {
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
    const quiz = document.querySelector('.quiz');

    // 4. Feedback / rating modal check ("Оцените урок", NPS, feedback)
    const feedbackModal = document.querySelector('.modal, [class*=feedback], [class*=rating-modal], .dialog');
    const skipFeedbackBtn = Array.from(document.querySelectorAll('button')).find(b => {
      const t = b.innerText?.trim();
      return t === 'Пропустить' || t === 'Позже' || t === 'Не сейчас' || t === 'Закрыть';
    });

    return {
      is403: false,
      url: window.location.href,
      title: document.title,
      hasStore: !!store,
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
      hasFeedbackModal: !!(feedbackModal && feedbackModal.offsetParent !== null),
      hasSkipFeedbackBtn: !!(skipFeedbackBtn && skipFeedbackBtn.offsetParent !== null)
    };
  }`);
}

function solveCodeTask() {
  return runInMain(`() => {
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

function handleQuiz() {
  return runInMain(`() => {
    const quiz = document.querySelector('.quiz');
    if (!quiz) return { hasQuiz: false };

    // Quizzes do not block course certification.
    // Try to find the correct answer in fiber props, otherwise pick first option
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

    // Click submit button
    const submit = quiz.querySelector('button[type=submit], .quiz__submit, button');
    if (submit) {
      submit.click();
      return { action: 'quiz_submitted' };
    }

    return { action: 'quiz_no_submit' };
  }`);
}

function advanceAndWait(currentUrl, currentTaskId, timeoutSec = 8) {
  const clickRes = runInMain(`() => {
    // 0. Close feedback/rating modal if present
    const skipBtn = Array.from(document.querySelectorAll('button')).find(b => {
      const t = b.innerText?.trim();
      return t === 'Пропустить' || t === 'Позже' || t === 'Не сейчас' || t === 'Закрыть';
    });
    if (skipBtn && skipBtn.offsetParent !== null) {
      skipBtn.click();
      return { action: 'clicked_skip_feedback' };
    }

    // 1. Solution button in footer (inside trainer)
    const solBtn = document.querySelector('.trainer-footer__solution-button');
    if (solBtn && solBtn.offsetParent !== null) {
      const txt = solBtn.innerText?.trim();
      solBtn.click();
      return { action: 'clicked_solution_btn', text: txt };
    }

    // 2. Button "Перейти к заданию" / "Начать урок"
    const goToTaskBtn = Array.from(document.querySelectorAll('button, a')).find(b => {
      const t = b.innerText?.trim();
      return t === 'Перейти к заданию' || t === 'Начать урок';
    });
    if (goToTaskBtn && goToTaskBtn.offsetParent !== null) {
      goToTaskBtn.click();
      return { action: 'clicked_go_to_task' };
    }

    // 3. Theory close button ("Перейти к заданию" overlay)
    const closeTheoryBtn = document.querySelector('.theory-panel__theory-close-button');
    if (closeTheoryBtn && closeTheoryBtn.offsetParent !== null) {
      closeTheoryBtn.click();
      return { action: 'clicked_close_theory' };
    }

    // 4. Next lesson button in theory / overview view
    const nextLessonBtn = document.querySelector('.next-lesson-control__button');
    if (nextLessonBtn && nextLessonBtn.offsetParent !== null) {
      const txt = nextLessonBtn.innerText?.trim();
      nextLessonBtn.click();
      return { action: 'clicked_next_lesson', text: txt };
    }

    // 5. Expand all collapsible sections
    const expanders = Array.from(document.querySelectorAll('.content-expander:not(.content-expander_expanded) button'));
    if (expanders.length > 0) {
      for (const b of expanders) b.click();
      return { action: 'expanded_content', count: expanders.length };
    }

    // 6. Generic forward navigation buttons
    const targetTexts = ['Далее', 'Следующий урок', 'К следующему уроку', 'Начать урок', 'Продолжить', 'Завершить урок'];
    const buttons = Array.from(document.querySelectorAll('button, [role=button], a'));
    for (const b of buttons) {
      if (b.offsetParent !== null && targetTexts.includes(b.innerText?.trim())) {
        b.click();
        return { action: 'clicked_generic', text: b.innerText?.trim() };
      }
    }

    return { action: 'none' };
  }`);

  if (!clickRes || clickRes.action === 'none') {
    return { changed: false };
  }

  if (clickRes.action === 'expanded_content' || clickRes.action === 'clicked_skip_feedback') {
    sleep(400);
    return { changed: true };
  }

  // Poll until URL or taskId changes to prevent double-clicking & 403s
  const maxChecks = Math.ceil(timeoutSec * 3);
  for (let i = 0; i < maxChecks; i++) {
    sleep(350);
    const cur = getPageState();
    if (cur.is403) {
      console.log('    Hit 403 on advance, backing up...');
      runInMain(`() => { window.history.back(); }`);
      sleep(2000);
      return { changed: false, hit403: true };
    }
    if (cur.url !== currentUrl || (cur.taskId && cur.taskId !== currentTaskId)) {
      return { changed: true, newUrl: cur.url, newTaskId: cur.taskId };
    }
  }

  return { changed: false };
}

async function run() {
  console.log('=== Yandex Practicum Speedrunner Started ===\n');
  let idleCount = 0;

  for (let step = 1; step <= 800; step++) {
    const state = getPageState();
    if (!state || state.error) {
      sleep(1500);
      continue;
    }

    // Auto-recover from 403
    if (state.is403) {
      console.log(`[Step ${step}] 403 detected! Returning back...`);
      runInMain(`() => { window.history.back(); }`);
      sleep(2500);
      continue;
    }

    // Check completion condition
    if (state.currentTopicPos === state.topicsCount && state.topicSolved) {
      console.log('\n🎉🎉🎉 SPRINT COMPLETED SUCCESSFULLY! 🎉🎉🎉');
      playSound('Спринт успешно завершён!');
      return;
    }

    console.log(`[Step ${step}] Topic ${state.currentTopicPos || '?'}/${state.topicsCount || '?'}: «${state.topicName || state.title}», Lesson: «${state.lessonName || 'overview'}»`);

    // 0. Dismiss feedback modal if blocking
    if (state.hasSkipFeedbackBtn) {
      console.log('  -> Feedback modal detected, dismissing...');
      advanceAndWait(state.url, state.taskId);
      idleCount = 0;
      continue;
    }

    // 1. If solution button is already visible, advance
    if (state.solBtnVisible) {
      console.log(`  -> Solution ready: "${state.solBtnText}", advancing...`);
      advanceAndWait(state.url, state.taskId);
      idleCount = 0;
      continue;
    }

    // 2. If coding task, solve it
    if (state.hasAnswerPanes) {
      console.log(`  -> Solving coding task: ${state.taskTitle} (${state.answerPanesCount} panes)`);
      solveCodeTask();

      let solved = false;
      for (let wait = 0; wait < 15; wait++) {
        sleep(800);
        const cur = getPageState();
        if (cur.is403) {
          runInMain(`() => { window.history.back(); }`);
          sleep(2000);
          break;
        }
        if (cur.taskSolved || cur.solBtnVisible) {
          console.log(`  -> Task verified solved!`);
          solved = true;
          break;
        }
      }

      if (solved) {
        advanceAndWait(state.url, state.taskId);
        idleCount = 0;
        continue;
      }
    }

    // 3. If quiz is present
    if (state.hasQuiz) {
      console.log('  -> Quiz detected, answering/skipping...');
      handleQuiz();
      sleep(1000);
      advanceAndWait(state.url, state.taskId);
      idleCount = 0;
      continue;
    }

    // 4. If theory or expanders
    if (state.unexpandedCount > 0 || state.nextLessonBtnVisible || state.closeTheoryBtnVisible || state.hasGoToTaskBtn) {
      console.log(`  -> Theory / Expanders (unexpanded: ${state.unexpandedCount})`);
      advanceAndWait(state.url, state.taskId);
      idleCount = 0;
      continue;
    }

    // Generic advance try
    const adv = advanceAndWait(state.url, state.taskId);
    if (adv.changed) {
      idleCount = 0;
      continue;
    }

    idleCount++;
    if (idleCount > 10) {
      console.log('  -> Idle limit reached. Waiting or completed.');
      break;
    }
    sleep(1500);
  }

  console.log('\n=== Speedrunner finished ===');
}

run().catch(err => console.error('Speedrunner error:', err));
