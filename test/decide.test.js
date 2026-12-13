'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { chooseAction, ACTIONS, isLoadingShell } = require('../lib/decide.js');

const base = {
  is403: false,
  currentTopicPos: 1,
  topicsCount: 5,
  topicSolved: false,
  hasSkipFeedbackBtn: false,
  solBtnVisible: false,
  hasAnswerPanes: false,
  hasTask: false,
  taskSolved: false,
  checkBtnVisible: false,
  hasQuiz: false,
  quizAnswered: false,
  nextLessonBtnVisible: false,
  closeTheoryBtnVisible: false,
  hasGoToTaskBtn: false,
};

test('goes back on a 403 page', () => {
  assert.equal(chooseAction({ ...base, is403: true }), ACTIONS.BACK);
});

test('stops when the sprint is completed', () => {
  const action = chooseAction({ ...base, currentTopicPos: 5, topicSolved: true });
  assert.equal(action, ACTIONS.DONE);
});

test('dismisses the feedback modal first', () => {
  assert.equal(chooseAction({ ...base, hasSkipFeedbackBtn: true }), ACTIONS.DISMISS_FEEDBACK);
});

test('advances when the solution button is visible', () => {
  assert.equal(chooseAction({ ...base, solBtnVisible: true }), ACTIONS.ADVANCE);
});

test('solves a coding task with author answer panes', () => {
  assert.equal(chooseAction({ ...base, hasTask: true, hasAnswerPanes: true }), ACTIONS.SOLVE);
});

test('checks a task without an author solution', () => {
  const action = chooseAction({ ...base, hasTask: true, checkBtnVisible: true });
  assert.equal(action, ACTIONS.CHECK);
});

test('does not re-check an already solved task', () => {
  const action = chooseAction({ ...base, hasTask: true, taskSolved: true, checkBtnVisible: true });
  assert.notEqual(action, ACTIONS.CHECK);
});

test('answers an unanswered quiz', () => {
  assert.equal(chooseAction({ ...base, hasQuiz: true }), ACTIONS.QUIZ);
});

test('ignores an answered quiz', () => {
  const action = chooseAction({ ...base, hasQuiz: true, quizAnswered: true });
  assert.notEqual(action, ACTIONS.QUIZ);
});

test('advances theory pages', () => {
  assert.equal(chooseAction({ ...base, nextLessonBtnVisible: true }), ACTIONS.ADVANCE);
  assert.equal(chooseAction({ ...base, closeTheoryBtnVisible: true }), ACTIONS.ADVANCE);
  assert.equal(chooseAction({ ...base, hasGoToTaskBtn: true }), ACTIONS.ADVANCE);
});

test('falls back to a generic advance attempt', () => {
  assert.equal(chooseAction(base), ACTIONS.TRY_ADVANCE);
});

test('treats an empty state as wait', () => {
  assert.equal(chooseAction(null), ACTIONS.WAIT);
  assert.equal(chooseAction(undefined), ACTIONS.WAIT);
});

test('does not treat missing progress fields as completion', () => {
  const action = chooseAction({ ...base, currentTopicPos: undefined, topicsCount: undefined });
  assert.notEqual(action, ACTIONS.DONE);
});

test('recognises a page that is still booting', () => {
  const shell = {
    is403: false,
    hasStore: false,
    hasTask: false,
    hasAnswerPanes: false,
    solBtnVisible: false,
    checkBtnVisible: false,
    nextLessonBtnVisible: false,
    closeTheoryBtnVisible: false,
    hasGoToTaskBtn: false,
    hasQuiz: false,
    hasSkipFeedbackBtn: false,
    unexpandedCount: 0,
  };
  assert.equal(isLoadingShell(shell), true);
});

test('a booted page is never mistaken for a booting one', () => {
  const shell = {
    is403: false,
    hasStore: false,
    hasTask: false,
    hasAnswerPanes: false,
    solBtnVisible: false,
    checkBtnVisible: false,
    nextLessonBtnVisible: false,
    closeTheoryBtnVisible: false,
    hasGoToTaskBtn: false,
    hasQuiz: false,
    hasSkipFeedbackBtn: false,
    unexpandedCount: 0,
  };
  for (const key of ['hasStore', 'hasTask', 'hasAnswerPanes', 'solBtnVisible', 'checkBtnVisible', 'nextLessonBtnVisible', 'closeTheoryBtnVisible', 'hasGoToTaskBtn', 'hasQuiz', 'hasSkipFeedbackBtn']) {
    assert.equal(isLoadingShell({ ...shell, [key]: true }), false, key);
  }
  assert.equal(isLoadingShell({ ...shell, unexpandedCount: 1 }), false, 'unexpandedCount');
  assert.equal(isLoadingShell({ ...shell, is403: true }), false, '403');
  assert.equal(isLoadingShell(null), false);
});
