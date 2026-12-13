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

module.exports = { chooseAction, ACTIONS, isSprintCompleted };
