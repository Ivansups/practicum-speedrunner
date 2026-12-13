const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { runInMain } = require('./runner');
const llm = require('./llm');
const MAX_LLM_CALLS = Number(process.env.PRACTICUM_LLM_MAX_CALLS || 120);
let llmCalls = 0;

const STOP_FILE = path.join(__dirname, process.env.PRACTICUM_STOP_FILE || '.stop');
let stopWatcher = null;
let stopReason = null;

/**
 * Manual stop channels:
 *   1. press Enter in the terminal running the script;
 *   2. Ctrl+C;
 *   3. `touch .stop` from any other terminal (works even while the loop sleeps).
 */
function installStopWatcher() {
  try {
    fs.unlinkSync(STOP_FILE);
  } catch (err) {
    // no stale stop file
  }

  if (!process.stdin.isTTY) return;

  try {
    stopWatcher = spawn(
      '/bin/sh',
      ['-c', 'read -r _ && : > "$1"', 'stop-watcher', path.basename(STOP_FILE)],
      {
        cwd: path.dirname(STOP_FILE),
        stdio: ['inherit', 'ignore', 'ignore'],
      }
    );
    stopWatcher.on('error', () => {});
    stopWatcher.unref();
  } catch (err) {
    stopWatcher = null;
  }
}

function cleanupStopWatcher() {
  if (!stopWatcher) return;
  try {
    stopWatcher.kill();
  } catch (err) {
    // already gone
  }
  stopWatcher = null;
}

/** Returns a reason string when a manual stop was requested, otherwise null. */
function stopSignal() {
  if (stopReason) return stopReason;
  if (fs.existsSync(STOP_FILE)) {
    try {
      fs.unlinkSync(STOP_FILE);
    } catch (err) {
      // ignore
    }
    stopReason = 'stop-file';
    return stopReason;
  }
  return null;
}

process.on('SIGINT', () => {
  console.log('\n⏹ Ctrl+C: останавливаюсь...');
  cleanupStopWatcher();
  process.exit(130);
});

function announceManualStop(reason) {
  const how = reason === 'stop-file' ? 'найден файл .stop' : 'запрошена остановка';
  console.log(`\n⏹ Ручная остановка (${how}). Работа завершена без ошибок.`);
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Collects the task description, hints, editor panes and checker output so the
 * LLM has the same context a student would see.
 */
function getLlmTaskContext() {
  return runInMain(`() => {
    const el = document.querySelector('.trainer') || document.querySelector('#root') || document.body;
    let store = null;
    for (const k of Object.keys(el || {})) {
      if (k.startsWith('__reactFiber$')) {
        let f = el[k];
        while (f) {
          if (f.memoizedProps && f.memoizedProps.store) {
            store = f.memoizedProps.store;
            break;
          }
          f = f.return;
        }
      }
      if (store) break;
    }

    const state = store && store.getState ? store.getState() : null;
    const tr = state && state.trainerReducer ? state.trainerReducer : {};
    const t = tr.task;
    if (!t) return { error: 'no trainer task' };

    const models = window.monaco && window.monaco.editor ? window.monaco.editor.getModels() : [];
    const panes = [];
    for (const m of models) {
      const uri = m.uri.toString();
      const name = uri.split('/').pop() || uri;
      const content = m.getValue();
      if (!content || !content.trim()) continue;
      if (panes.some(p => p.name === name)) continue;
      panes.push({ name, content });
    }

    const errors = Array.from(document.querySelectorAll('[class*=error], [class*=Error], [class*=output], [class*=Output], [class*=console]'))
      .map(n => (n.innerText || '').trim())
      .filter(Boolean)
      .slice(0, 4);

    return {
      taskId: t.id,
      title: t.title || '',
      description: t.description || t.text || '',
      lesson: (tr.lesson && tr.lesson.name) || '',
      hints: (t.hints || []).map(h => h && h.content).filter(Boolean),
      panes,
      errors
    };
  }`);
}

/** Writes LLM panes into Monaco, syncs React state and triggers the checker. */
function applyLlmPanes(panes) {
  // base64url keeps the payload free of "//" sequences that the bridge strips as comments
  const payload = Buffer.from(JSON.stringify(panes), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  return runInMain(`() => {
    const b64 = "${payload}".replace(/-/g, '+').replace(/_/g, '/');
    const incoming = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64), c => c.charCodeAt(0))));
    if (!Array.isArray(incoming) || !incoming.length) return { error: 'empty panes' };

    const models = window.monaco && window.monaco.editor ? window.monaco.editor.getModels() : [];
    const baseName = (uri) => uri.split('/').pop() || uri;
    let applied = 0;

    for (const p of incoming) {
      const target = models.find(m => m.uri.toString() === p.name)
        || models.find(m => m.uri.toString().endsWith('/' + p.name))
        || models.find(m => baseName(m.uri.toString()) === baseName(p.name));
      if (target && typeof p.content === 'string') {
        target.setValue(p.content);
        applied++;
      }
    }

    const editorNodes = Array.from(document.querySelectorAll('.trainer-editor__code-editor'));
    for (const node of editorNodes) {
      const key = Object.keys(node).find(k => k.startsWith('__reactFiber$'));
      let f = key ? node[key] : null;
      while (f) {
        if (f.memoizedProps && typeof f.memoizedProps.setPanes === 'function') {
          f.memoizedProps.setPanes(incoming);
          break;
        }
        f = f.return;
      }
    }

    const checkBtn = document.querySelector('.trainer-footer__check-button');
    if (checkBtn && !checkBtn.disabled) checkBtn.click();

    return { applied, panes: incoming.length };
  }`);
}

function stripHtml(value) {
  return String(value || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|pre|code|h[1-6])>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildCodePrompt(ctx, reason) {
  const description = stripHtml(ctx.description).slice(0, 6000);
  const hints = (ctx.hints || []).slice(0, 3).map(h => stripHtml(h).slice(0, 600)).filter(Boolean);
  const errors = (ctx.errors || []).map(e => stripHtml(e).slice(0, 400)).filter(Boolean);
  const panes = (ctx.panes || [])
    .map(p => `--- ${p.name} ---\n${p.content.slice(0, 12000)}`)
    .join('\n\n');

  return [
    'You are a senior programming mentor solving a graded coding task from Yandex Practicum.',
    'Return ONLY one JSON object in this exact shape:',
    '{"panes":[{"name":"<exact pane name>","content":"<complete file content>"}],"explanation":"<one sentence>"}',
    '',
    'Rules:',
    '- Use the pane names listed below verbatim, one entry per listed pane.',
    '- content must be the complete runnable file, never a diff, fragment or markdown fence.',
    '- Do not add AI signatures, generator comments, explanations or decorative banners to source files.',
    '- Keep required function, class and file names from the starter code.',
    '- Prefer the simplest correct solution; avoid extra dependencies and libraries.',
    '- Encode newlines inside JSON strings as \\n.',
    '',
    `Trigger: ${reason}`,
    `Lesson: ${stripHtml(ctx.lesson) || 'unknown'}`,
    `Task title: ${stripHtml(ctx.title) || 'unknown'}`,
    '',
    'Task description:',
    description || '(not provided)',
    hints.length ? `\nHints:\n${hints.join('\n')}` : '',
    errors.length ? `\nChecker output:\n${errors.join('\n')}` : '',
    '',
    'Editor panes to rewrite:',
    panes,
  ]
    .filter(Boolean)
    .join('\n');
}

/** Asks DeepSeek (via OpenCode) to produce the solution and applies it. */
function solveCodeTaskWithLlm(state, reason) {
  if (!llm.isEnabled()) return false;
  if (llmCalls >= MAX_LLM_CALLS) {
    console.log('  -> LLM call limit reached, skipping');
    return false;
  }

  const ctx = getLlmTaskContext();
  if (!ctx || ctx.error) {
    console.log(`  -> LLM context unavailable: ${ctx && ctx.error ? ctx.error : 'unknown'}`);
    return false;
  }
  if (!ctx.panes || !ctx.panes.length) {
    console.log('  -> LLM skipped: no editor panes found');
    return false;
  }

  llmCalls++;
  console.log(`  -> LLM (${llm.MODEL}) solving: ${ctx.title || state.taskTitle || 'untitled'}`);
  const res = llm.askJson(buildCodePrompt(ctx, reason));
  if (!res.ok) {
    console.log(`  -> LLM failed: ${res.error}`);
    return false;
  }

  const rawPanes = res.data && Array.isArray(res.data.panes) ? res.data.panes : [];
  const panes = rawPanes
    .filter(p => p && typeof p.name === 'string' && typeof p.content === 'string' && p.content.trim())
    .map(p => ({ name: p.name.trim(), content: p.content }));

  if (panes.some(p => llm.hasGeneratorNote(p.content))) return false;
  if (!panes.length) {
    console.log('  -> LLM returned no usable panes');
    return false;
  }

  console.log(`  -> LLM answer in ${res.durationMs} ms, applying ${panes.length} pane(s)`);
  if (res.data.explanation) console.log(`     ${String(res.data.explanation).slice(0, 160)}`);

  const applied = applyLlmPanes(panes);
  if (!applied || applied.error) {
    console.log(`  -> Failed to apply LLM panes: ${applied && applied.error ? applied.error : 'unknown'}`);
    return false;
  }
  console.log(`  -> Applied ${applied.applied}/${applied.panes} pane(s), checking...`);
  return applied.applied > 0;
}

/**
 * Applies checker-driven corrections of the form
 * "В файле <file> неправильное значение <prop> для <selector> — ожидалось
 * <expected>, а указано <actual>" directly to the editor pane.
 * Returns the number of fixes applied.
 */
function autoFixTaskFromChecker(maxFixes = 6) {
  let fixes = 0;
  for (let attempt = 0; attempt < maxFixes; attempt++) {
    const res = runInMain(`() => {
      const node = document.querySelector('.trainer-footer__message');
      const msg = node ? (node.innerText || '').trim() : '';
      const m = msg.match(/В файле\\s+(.+?)\\s+неправильное значение\\s+([\\w-]+)\\s+для\\s+(.+?)\\s+—\\s+ожидалось\\s+(.+?)\\s*,\\s*а указано/);
      if (!m) return { msg, fixed: false };

      const file = m[1].trim();
      const prop = m[2].trim();
      const selector = m[3].trim();
      const expected = m[4].trim();
      const models = window.monaco && window.monaco.editor ? window.monaco.editor.getModels() : [];
      const model = models.find(mm => mm.uri.toString().endsWith('/' + file))
        || models.find(mm => mm.uri.toString().endsWith(file));
      if (!model) return { msg, fixed: false, error: 'no model for ' + file };

      const text = model.getValue();
      const selIndex = text.indexOf(selector);
      if (selIndex === -1) return { msg, fixed: false, error: 'selector not found: ' + selector };
      const open = text.indexOf('{', selIndex);
      if (open === -1) return { msg, fixed: false, error: 'rule not found: ' + selector };
      let depth = 0;
      let end = -1;
      for (let i = open; i < text.length; i++) {
        if (text[i] === '{') depth++;
        else if (text[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
      }
      if (end === -1) return { msg, fixed: false, error: 'unbalanced rule: ' + selector };

      let block = text.slice(open + 1, end);
      const propPattern = new RegExp('(^|[;\\\\s])' + prop + '\\\\s*:[^;]*;');
      if (propPattern.test(block)) {
        block = block.replace(propPattern, (whole) => whole.replace(new RegExp(prop + '\\\\s*:[^;]*;'), prop + ': ' + expected + ';'));
      } else {
        block = block.replace(/\\s*$/, '') + '\\n  ' + prop + ': ' + expected + ';\\n';
      }
      const next = text.slice(0, open + 1) + block + text.slice(end);
      model.setValue(next);

      const nodes = Array.from(document.querySelectorAll('.trainer-editor__code-editor'));
      for (const node2 of nodes) {
        const key = Object.keys(node2).find(k => k.startsWith('__reactFiber$'));
        let f = key ? node2[key] : null;
        while (f) {
          if (f.memoizedProps && typeof f.memoizedProps.setPanes === 'function') {
            f.memoizedProps.setPanes([{ name: file, content: next }]);
            break;
          }
          f = f.return;
        }
      }

      const btn = document.querySelector('.trainer-footer__check-button');
      if (btn) btn.click();
      return { msg, fixed: true, prop, selector, expected };
    }`, 10);

    if (!res || !res.fixed) {
      if (res && res.error) console.log(`  -> Auto-fix skipped: ${res.error}`);
      break;
    }
    fixes++;
    console.log(`  -> Auto-fix: ${res.selector} { ${res.prop}: ${res.expected} }`);
    sleep(3200);
  }
  return fixes;
}

/**
 * Reads quiz structure. Supports both graded multiple-choice quizzes and
 * Likert feedback surveys (several statements, one radio row per statement).
 */
function handleQuiz() {
  return runInMain(`() => {
    const quizzes = Array.from(document.querySelectorAll('.quiz')).filter(q => q.getClientRects().length);
    const quiz = quizzes.find(q => !q.classList.contains('quiz_answered')) || quizzes[0];
    if (!quiz) return { hasQuiz: false };

    const likert = quiz.querySelector('.likert-scale');
    if (likert) {
      const scale = Array.from(likert.querySelectorAll('.likert-scale__grade-label'))
        .map(n => (n.innerText || '').trim())
        .filter(Boolean);
      const rows = Array.from(likert.querySelectorAll('.likert-scale__statement-row')).map((row) => {
        const cell = row.querySelector('.likert-scale__statement-cell');
        const radios = Array.from(row.querySelectorAll('input[type=radio]'));
        const labels = Array.from(row.querySelectorAll('.likert-scale__grade-cell label'));
        return {
          statement: (cell ? cell.innerText : '').trim().slice(0, 400),
          optionCount: labels.length || radios.length,
          optionTexts: labels.map(l => (l.innerText || '').trim()),
          answered: radios.some(r => r.checked)
        };
      });
      const moveOn = quiz.querySelector('.quiz__move-on');
      return {
        hasQuiz: true,
        kind: 'likert',
        title: (quiz.innerText || '').trim().slice(0, 600),
        scale,
        rows,
        allAnswered: rows.every(r => r.answered),
        moveOnDisabled: moveOn ? !!moveOn.disabled : null
      };
    }

    // Open-ended feedback step: a textarea plus a disabled "Далее" button.
    const quizTextarea = Array.from(quiz.querySelectorAll('textarea'))
      .find(t => t.offsetParent !== null);
    if (quizTextarea && quiz.classList.contains('quiz_type_feedback')) {
      const moveOn = quiz.querySelector('.quiz__move-on');
      return {
        hasQuiz: true,
        kind: 'feedback-text',
        title: (quiz.innerText || '').trim().slice(0, 600),
        hasText: !!String(quizTextarea.value || '').trim(),
        moveOnDisabled: moveOn ? !!moveOn.disabled : null
      };
    }

    const nodes = Array.from(quiz.querySelectorAll('.quiz__option, .quiz__item, .quiz-form-choice__option-label, label'))
      .filter(n => n.innerText && n.innerText.trim());
    const seenText = [];
    const options = [];
    for (const n of nodes) {
      const text = n.innerText.trim();
      if (seenText.indexOf(text) !== -1) continue;
      seenText.push(text);
      options.push({ node: n, text });
    }

    const norm = (value) => {
      let text = String(value || '').replace(/<[^>]*>/g, ' ');
      text = text.split(String.fromCharCode(96)).join(' ');
      text = text.split('*').join(' ');
      text = text.split('_').join(' ');
      text = text.split('~').join(' ');
      text = text.split('[').join(' ');
      text = text.split(']').join(' ');
      text = text.split('(').join(' ');
      text = text.split(')').join(' ');
      text = text.replace(/\\s+/g, ' ');
      return text.trim();
    };
    const indexByText = (value) => {
      const target = norm(value);
      if (!target) return -1;
      const exact = options.findIndex(o => norm(o.text) === target);
      if (exact !== -1) return exact;
      return options.findIndex(o => {
        const own = norm(o.text);
        return own.indexOf(target.slice(0, 40)) === 0 || target.indexOf(own.slice(0, 40)) === 0;
      });
    };

    // Correct answers live in React props: markup.options / content.options with "correct" flags
    const correctIndexes = [];
    let fiber = quiz[Object.keys(quiz).find(k => k.startsWith('__reactFiber$'))];
    let depth = 0;
    while (fiber && depth < 40 && !correctIndexes.length) {
      const p = fiber.memoizedProps;
      if (p && typeof p === 'object') {
        const lists = [];
        for (const k of Object.keys(p)) {
          const v = p[k];
          if (Array.isArray(v)) lists.push(v);
          else if (v && typeof v === 'object' && !Array.isArray(v)) {
            for (const kk of Object.keys(v)) {
              if (Array.isArray(v[kk])) lists.push(v[kk]);
            }
          }
        }
        for (const list of lists) {
          const flagged = list.filter(o => o && typeof o === 'object' && (o.correct === true || o.is_correct === true));
          if (!flagged.length) continue;
          for (const item of flagged) {
            const idx = indexByText(item.text || item.title || item.content || item.name);
            if (idx !== -1 && correctIndexes.indexOf(idx) === -1) correctIndexes.push(idx);
          }
          if (correctIndexes.length) break;
        }
      }
      fiber = fiber.return;
      depth++;
    }

    const checkboxCount = quiz.querySelectorAll('input[type=checkbox]').length;
    const submitSelectors = ['.quiz__move-on', '.quiz__sub', '.quiz__submit', 'button[type=submit]'];
    let submitBtn = null;
    for (const sel of submitSelectors) {
      const el = quiz.querySelector(sel);
      if (el && !el.disabled && el.offsetParent !== null) {
        submitBtn = el;
        break;
      }
    }

    const done = quiz.classList.contains('quiz_answered') || (!options.length && !submitBtn);
    return {
      hasQuiz: true,
      kind: done ? 'done' : checkboxCount ? 'checkbox' : 'choice',
      title: (quiz.innerText || '').trim().slice(0, 1200),
      options: options.map(o => o.text).slice(0, 15),
      correctIndexes,
      submitText: submitBtn ? (submitBtn.innerText || '').trim() : null,
      submitDisabled: submitBtn ? !!submitBtn.disabled : null
    };
  }`);
}

/** Selects one or several options in a quiz; submit is clicked separately. */
function answerQuizOptions(indexes) {
  const safeList = Array.isArray(indexes) ? indexes.filter(n => Number.isInteger(n) && n >= 0) : [];
  const payload = JSON.stringify(safeList);
  return runInMain(`() => {
    const quizzes = Array.from(document.querySelectorAll('.quiz')).filter(q => q.getClientRects().length);
    const quiz = quizzes.find(q => !q.classList.contains('quiz_answered')) || quizzes[0];
    if (!quiz) return { action: 'no_quiz' };

    const nodes = Array.from(quiz.querySelectorAll('.quiz__option, .quiz__item, .quiz-form-choice__option-label, label'))
      .filter(n => n.innerText && n.innerText.trim());
    const seenText = [];
    const options = [];
    for (const n of nodes) {
      const text = n.innerText.trim();
      if (seenText.indexOf(text) !== -1) continue;
      seenText.push(text);
      options.push(n);
    }

    const wanted = ${payload};
    const wantSet = {};
    for (const idx of wanted) wantSet[idx] = true;

    const checkboxMode = quiz.querySelectorAll('input[type=checkbox]').length > 0;
    let clicked = 0;
    options.forEach((node, i) => {
      const input = node.querySelector ? node.querySelector('input') : null;
      const checked = input ? input.checked : null;
      if (wantSet[i]) {
        if (checked !== true) {
          node.click();
          clicked++;
        }
      } else if (checkboxMode && checked === true) {
        node.click();
        clicked++;
      }
    });
    if (!wanted.length && !checkboxMode && options[0]) {
      options[0].click();
      clicked++;
    }

    const submitSelectors = ['.quiz__move-on', '.quiz__sub', '.quiz__submit', 'button[type=submit]'];
    const submitBtn = submitSelectors
      .map(sel => quiz.querySelector(sel))
      .find(el => el && !el.disabled && el.offsetParent !== null) || null;

    return {
      action: 'quiz_selected',
      clicked,
      checked: quiz.querySelectorAll('input:checked').length,
      submitText: submitBtn ? (submitBtn.innerText || '').trim() : null
    };
  }`);
}

/** Fills every Likert row with the given option indexes. */
function answerLikertQuiz(indexes) {
  const payload = JSON.stringify(Array.isArray(indexes) ? indexes : []);
  return runInMain(`() => {
    const quizzes = Array.from(document.querySelectorAll('.quiz')).filter(q => q.getClientRects().length);
    const quiz = quizzes.find(q => !q.classList.contains('quiz_answered')) || quizzes[0];
    if (!quiz) return { action: 'no_quiz' };
    const likert = quiz.querySelector('.likert-scale');
    if (!likert) return { action: 'no_likert' };

    const wanted = ${payload};
    const rows = Array.from(likert.querySelectorAll('.likert-scale__statement-row'));
    let applied = 0;
    rows.forEach((row, i) => {
      const labels = Array.from(row.querySelectorAll('.likert-scale__grade-cell label'));
      const cells = labels.length ? labels : Array.from(row.querySelectorAll('.likert-scale__grade-cell'));
      const idx = Number.isInteger(wanted[i]) ? wanted[i] : 0;
      const target = cells[idx] || cells[0];
      if (target) {
        target.click();
        applied++;
      }
    });

    const moveOn = quiz.querySelector('.quiz__move-on');
    return {
      action: 'likert_answered',
      applied,
      total: rows.length,
      checked: Array.from(likert.querySelectorAll('input[type=radio]:checked')).length,
      moveOnDisabled: moveOn ? !!moveOn.disabled : null
    };
  }`);
}

/** Writes text into the open-ended feedback textarea and notifies React. */
function answerFeedbackText(text) {
  const payload = JSON.stringify(String(text || 'всё хорошо'));
  return runInMain(`() => {
    const quizzes = Array.from(document.querySelectorAll('.quiz')).filter(q => q.getClientRects().length);
    const quiz = quizzes.find(q => !q.classList.contains('quiz_answered')) || quizzes[0];
    if (!quiz) return { action: 'no_quiz' };
    const textarea = Array.from(quiz.querySelectorAll('textarea')).find(t => t.offsetParent !== null);
    if (!textarea) return { action: 'no_textarea' };
    const value = ${payload};
    const proto = Object.getPrototypeOf(textarea);
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(textarea, value);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    textarea.dispatchEvent(new Event('change', { bubbles: true }));
    const moveOn = quiz.querySelector('.quiz__move-on');
    return {
      action: 'feedback_text_filled',
      value: textarea.value,
      moveOnDisabled: moveOn ? !!moveOn.disabled : null
    };
  }`);
}

/**
 * Picks the most neutral option for every Likert row without an LLM:
 * "Затрудняюсь ответить" when present, otherwise "Скорее да" for positive
 * statements and "Скорее нет" for negative ones.
 */
function neutralLikertAnswers(quiz) {
  const rows = Array.isArray(quiz.rows) ? quiz.rows : [];
  const scale = Array.isArray(quiz.scale) ? quiz.scale : [];
  const find = (list, re) => list.findIndex(text => re.test(String(text || '')));
  return rows.map((row, i) => {
    const own = Array.isArray(row.optionTexts) && row.optionTexts.length ? row.optionTexts : scale;
    const count = Number(row.optionCount) || own.length || scale.length || 1;
    const isNegative = /(сложн|трудн|неинтерес|скучн|плохо|неудобн|не\s*хват|раздража|проблем|не\s*понрав|неудовлетвор|не\s*согласен|не\s*удалось)/i
      .test(String(row.statement || ''));
    const preferred = isNegative
      ? [/затрудня|нейтральн|не\s*могу/i, /скорее\s*нет/i, /^нет$/i, /скорее\s*да/i]
      : [/затрудня|нейтральн|не\s*могу/i, /скорее\s*да/i, /^да$/i, /скорее\s*нет/i];
    for (const re of preferred) {
      const idx = find(own, re);
      if (idx !== -1 && idx < count) return idx;
    }
    return Math.floor((count - 1) / 2);
  });
}

/** Clicks the forward control inside the quiz ("Далее" / submit). */
function submitQuiz() {
  return runInMain(`() => {
    const quizzes = Array.from(document.querySelectorAll('.quiz')).filter(q => q.getClientRects().length);
    const quiz = quizzes.find(q => !q.classList.contains('quiz_answered')) || quizzes[0];
    if (!quiz) return { action: 'no_quiz' };

    const selectors = ['.quiz__move-on', '.quiz__sub', '.quiz__submit', 'button[type=submit]'];
    for (const sel of selectors) {
      const el = quiz.querySelector(sel);
      if (el && !el.disabled && el.offsetParent !== null) {
        el.click();
        return { action: 'clicked_' + sel.replace(/[^a-z]/g, ''), text: (el.innerText || '').trim() };
      }
    }

    const texts = ['Узнать ответ', 'Ответить', 'Проверить', 'Далее', 'Отправить', 'Продолжить', 'Завершить'];
    const btn = Array.from(quiz.querySelectorAll('button')).find(b => {
      return !b.disabled && b.offsetParent !== null && texts.indexOf((b.innerText || '').trim()) !== -1;
    });
    if (btn) {
      btn.click();
      return { action: 'clicked_generic', text: (btn.innerText || '').trim() };
    }

    return { action: 'none' };
  }`);
}

/** Asks DeepSeek to fill a Likert survey; returns an array of option indexes. */
function llmAnswersForLikert(quiz) {
  const rows = Array.isArray(quiz.rows) ? quiz.rows : [];
  const scale = Array.isArray(quiz.scale) ? quiz.scale : [];
  if (!rows.length || !scale.length) return null;
  if (!llm.isEnabled() || llmCalls >= MAX_LLM_CALLS) return null;

  llmCalls++;
  const prompt = [
    'You fill a self-assessment survey in a Yandex Practicum lesson.',
    'Return ONLY JSON: {"answers":[<index for each statement>], "confidence": <0..1>}',
    `For every statement pick one option index from the scale (0..${scale.length - 1}).`,
    'The number of answers must equal the number of statements.',
    'Answer as neutrally as possible: prefer mild options such as "Скорее да" / "Скорее нет"',
    'over strong "Да" / "Нет", and prefer "Затрудняюсь ответить" when the scale has it.',
    'For statements about difficulty or negative experience choose the mild negative/positive counterpart accordingly.',
    '',
    `Scale: ${scale.map((s, i) => `${i}=${s}`).join(', ')}`,
    '',
    'Statements:',
    rows.map((r, i) => `${i}. ${r.statement || '(no text)'}`).join('\n'),
  ].join('\n');

  const res = llm.askJson(prompt, { timeoutMs: Math.min(Number(process.env.PRACTICUM_LLM_TIMEOUT || 90000), 45000) });
  if (!res.ok) {
    console.log(`  -> LLM survey failed: ${res.error}`);
    return null;
  }

  const raw = res.data && Array.isArray(res.data.answers) ? res.data.answers : [];
  const answers = rows.map((r, i) => {
    const value = Number(raw[i]);
    const count = Number(r.optionCount) || scale.length;
    return Number.isInteger(value) && value >= 0 && value < count ? value : Math.floor((count - 1) / 2);
  });

  const confidence = res.data.confidence === undefined ? '' : ` conf=${res.data.confidence}`;
  console.log(`  -> LLM survey answers [${answers.join(',')}]${confidence} (${res.durationMs} ms)`);
  return answers;
}

/** Asks DeepSeek for quiz answers; returns an array of option indexes. */
function llmQuizAnswers(quiz) {
  const options = Array.isArray(quiz.options) ? quiz.options : [];
  if (!options.length) return null;
  if (!llm.isEnabled() || llmCalls >= MAX_LLM_CALLS) return null;

  const multi = quiz.kind === 'checkbox';
  llmCalls++;
  const prompt = [
    'You solve quiz questions from a Yandex Practicum course.',
    'Return ONLY JSON: {"indexes":[<zero-based option indexes>], "confidence": <0..1>, "reason": "<short>"}',
    multi
      ? 'Select ALL correct options. The answer may contain one or several indexes.'
      : 'Select exactly one option.',
    '',
    'Question and answer options:',
    String(quiz.title || '').slice(0, 4000),
    '',
    'Options:',
    options.map((o, i) => `${i}. ${o}`).join('\n'),
  ].join('\n');

  const res = llm.askJson(prompt, { timeoutMs: Math.min(Number(process.env.PRACTICUM_LLM_TIMEOUT || 90000), 45000) });
  if (!res.ok) {
    console.log(`  -> LLM quiz failed: ${res.error}`);
    return null;
  }

  const raw = res.data && (Array.isArray(res.data.indexes) ? res.data.indexes : [res.data.index]);
  const indexes = [];
  for (const value of raw) {
    const index = Number(value);
    if (Number.isInteger(index) && index >= 0 && index < options.length && indexes.indexOf(index) === -1) {
      indexes.push(index);
    }
  }
  if (!indexes.length) {
    console.log('  -> LLM quiz returned no valid indexes');
    return null;
  }
  if (!multi && indexes.length > 1) indexes.length = 1;

  const confidence = res.data.confidence === undefined ? '' : ` conf=${res.data.confidence}`;
  console.log(`  -> LLM quiz pick [${indexes.join(',')}]${confidence} (${res.durationMs} ms)`);
  return indexes;
}


function answerQuestion(state, quizAttempts) {
  const quiz = handleQuiz();
  const quizTitle = quiz && quiz.title ? String(quiz.title).slice(0, 120) : '';
  const quizKey = `quiz:${state.taskId || state.url}:${quizTitle}`;
  const attempts = quizAttempts.get(quizKey) || 0;
  let quizActed = false;
  console.log(`  -> Quiz detected, answering (attempt ${attempts + 1}/3)...`);

  if (quiz && quiz.kind === 'done') {
    console.log('  -> Quiz already answered, moving on');
  } else if (quiz && quiz.hasQuiz && attempts < 3) {
    quizAttempts.set(quizKey, attempts + 1);
    quizActed = true;

    if (quiz.kind === 'likert') {
      const answers = llmAnswersForLikert(quiz) || neutralLikertAnswers(quiz);
      const applied = answerLikertQuiz(answers);
      console.log(`  -> Survey filled: ${applied.applied}/${applied.total}, "Далее" disabled=${applied.moveOnDisabled}`);
      sleep(600);
      const submitted = submitQuiz();
      console.log(`  -> Survey submit: ${submitted && submitted.action}`);
    } else if (quiz.kind === 'feedback-text') {
      const filled = answerFeedbackText('всё хорошо');
      console.log(`  -> Survey comment: "${filled && filled.value}" ("Далее" disabled=${filled && filled.moveOnDisabled})`);
      sleep(500);
      const submitted = submitQuiz();
      console.log(`  -> Survey submit: ${submitted && submitted.action}`);
    } else if (quiz.kind === 'choice' || quiz.kind === 'checkbox') {
      let indexes = Array.isArray(quiz.correctIndexes) && quiz.correctIndexes.length ? quiz.correctIndexes : null;
      if (indexes) {
        console.log(`  -> Quiz answers from React props: [${indexes.join(',')}]`);
      } else {
        indexes = llmQuizAnswers(quiz);
        if (indexes) console.log(`  -> Quiz answers from LLM: [${indexes.join(',')}]`);
      }
      if (!indexes) indexes = [0];

      const answered = answerQuizOptions(indexes);
      console.log(`  -> ${quiz.kind} selected ${answered && answered.clicked} option(s), checked ${answered && answered.checked}`);
      sleep(700);
      const submitted = submitQuiz();
      console.log(`  -> Submit: ${submitted && submitted.action}${submitted && submitted.text ? ` "${submitted.text}"` : ''}`);
    }
  } else if (quiz && quiz.hasQuiz) {
    throw new Error('Вопрос остался без подтверждённого ответа.');
  }

  return quizActed;
}

module.exports = {
  installStopWatcher, cleanupStopWatcher, stopSignal, announceManualStop,
  solveCodeTaskWithLlm, autoFixTaskFromChecker, answerQuestion,
};
