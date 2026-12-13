'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { nextLessonHref, lessonIdFromHref } = require('../lib/roadmap.js');

const L = (n, solved = false, topic = 't1') => ({
  title: `Урок ${n}`,
  href: `/learn/c/courses/k/sprints/s/topics/${topic}/lessons/l${n}/`,
  solved,
});

test('takes the next unsolved lesson after the current one', () => {
  assert.equal(nextLessonHref([L(1, true), L(2, true), L(3), L(4)], L(2).href), L(3).href);
});

test('skips solved lessons', () => {
  assert.equal(nextLessonHref([L(1, true), L(2), L(3, true)], L(1).href), L(2).href);
});

test('falls back to any other unsolved lesson when the rest of the topic is done', () => {
  const lessons = [L(1), L(2, true), L(3, true)];
  assert.equal(nextLessonHref(lessons, L(3).href), L(1).href);
  // the current lesson itself is never a target: that would loop forever
  assert.equal(nextLessonHref([L(3)], L(3).href), null);
});

test('returns null when everything is solved or the list is empty', () => {
  assert.equal(nextLessonHref([L(1, true), L(2, true)], L(1).href), null);
  assert.equal(nextLessonHref([], L(1).href), null);
  assert.equal(nextLessonHref(null, L(1).href), null);
});

test('ignores links that are not lessons and duplicate hrefs', () => {
  const lessons = [L(1, true), L(1, false), { href: '/learn/c/courses/k/' }, { href: '' }, null];
  // the duplicate collapses to the first entry (solved), so there is nothing to go to
  assert.equal(nextLessonHref(lessons, L(1).href), null);
  assert.equal(nextLessonHref([...lessons, L(2)], L(1).href), L(2).href);
});

test('does not depend on a trailing slash or a hash in the current url', () => {
  const lessons = [L(1, true), L(2)];
  assert.equal(nextLessonHref(lessons, `https://practicum.yandex.ru${L(1).href}#x`), L(2).href);
  assert.equal(nextLessonHref(lessons, L(1).href.replace(/\/$/, '')), L(2).href);
});

test('matches a trainer url against a learn roadmap link by lesson id', () => {
  const current = '45ead88f-b7e9-4373-a11b-833253ead5f5';
  const next = 'b91570e1-7eeb-45ab-8900-105664155d47';
  const lessons = [
    { title: 'current', href: `/learn/c/courses/k/sprints/s/topics/t/lessons/${current}/`, solved: false },
    { title: 'next', href: `/learn/c/courses/k/sprints/s/topics/t/lessons/${next}/`, solved: false },
  ];
  const trainerUrl = `https://practicum.yandex.ru/trainer/ap-frontend-st/lesson/${current}/task/x/`;
  // without the id match the runner would "skip" to the lesson it is already on
  assert.equal(nextLessonHref(lessons, trainerUrl), lessons[1].href);
});

test('extracts a lesson id from train and learn urls', () => {
  const id = '45ead88f-b7e9-4373-a11b-833253ead5f5';
  assert.equal(lessonIdFromHref(`/learn/c/courses/k/sprints/s/topics/t/lessons/${id}/`), id);
  assert.equal(lessonIdFromHref(`https://practicum.yandex.ru/trainer/ap-frontend-st/lesson/${id}/task/x/`), id);
  assert.equal(lessonIdFromHref('/learn/c/courses/k/'), null);
});
