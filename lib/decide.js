'use strict';

const ACTIONS = Object.freeze({
  WAIT: 'wait',
  BACK: 'back',
  DONE: 'done',
  DISMISS_FEEDBACK: 'dismiss-feedback',
  ADVANCE: 'advance',
  SOLVE: 'solve',
  CHECK: 'check',
  QUIZ: 'quiz',
  TRY_ADVANCE: 'try-advance',
});

function isSprintCompleted(state) {
  return (
    Number.isInteger(state.currentTopicPos) &&
    Number.isInteger(state.topicsCount) &&
    state.currentTopicPos === state.topicsCount &&
    state.topicSolved === true
  );
}

/**
 * Single source of truth for the run loop order. Keeping it pure makes the
 * automaton testable without Chrome.
 */
function chooseAction(state) {
  if (!state) return ACTIONS.WAIT;
  if (state.is403) return ACTIONS.BACK;
  if (isSprintCompleted(state)) return ACTIONS.DONE;
  if (state.hasSkipFeedbackBtn) return ACTIONS.DISMISS_FEEDBACK;
  if (state.solBtnVisible) return ACTIONS.ADVANCE;
  if (state.hasAnswerPanes) return ACTIONS.SOLVE;
  if (state.hasTask && !state.taskSolved && state.checkBtnVisible) return ACTIONS.CHECK;
  if (state.hasQuiz && !state.quizAnswered) return ACTIONS.QUIZ;
  if (state.nextLessonBtnVisible || state.closeTheoryBtnVisible || state.hasGoToTaskBtn) {
    return ACTIONS.ADVANCE;
  }
  return ACTIONS.TRY_ADVANCE;
}

/**
 * The SPA answers with an almost empty shell while it boots: no store, no
 * controls, nothing to click. Treating that as "idle" burns the idle budget and
 * hammers a throttled tab, so the loop waits for the page instead.
 */
function isLoadingShell(state) {
  if (!state || state.is403) return false;
  return (
    !state.hasStore &&
    !state.hasTask &&
    !state.hasAnswerPanes &&
    !state.solBtnVisible &&
    !state.checkBtnVisible &&
    !state.nextLessonBtnVisible &&
    !state.closeTheoryBtnVisible &&
    !state.hasGoToTaskBtn &&
    !state.hasQuiz &&
    !state.hasSkipFeedbackBtn &&
    !state.unexpandedCount
  );
}

module.exports = { chooseAction, ACTIONS, isSprintCompleted, isLoadingShell };
