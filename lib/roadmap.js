'use strict';

/**
 * The sprint roadmap is the source of truth for "what is next": the platform
 * renders every lesson of the sprint in the sidebar with its href and solved
 * state. Walking that list is deterministic — unlike clicking whatever "Далее"
 * the current page happens to show.
 */

function normalizeHref(href) {
  if (typeof href !== 'string') return '';
  return href.split('#')[0].split('?')[0].replace(/\/+$/, '');
}

/**
 * Next lesson worth opening: the first unsolved one after the current lesson,
 * then any unsolved one (the sprint may have gaps), then nothing.
 */
function nextLessonHref(lessons, currentUrl) {
  if (!Array.isArray(lessons)) return null;

  const unique = new Map();
  for (const lesson of lessons) {
    const href = lesson && lesson.href;
    if (!href || !href.includes('/lessons/')) continue;
    const key = normalizeHref(href);
    if (!unique.has(key)) unique.set(key, { ...lesson, href });
  }

  const list = [...unique.values()];
  if (list.length === 0) return null;

  const current = normalizeHref(currentUrl);
  const currentId = lessonIdFromHref(currentUrl);
  // The runner sits on a trainer URL while the roadmap links are learn URLs:
  // match by lesson id first, then by the normalised href.
  const indexById = currentId ? list.findIndex((l) => lessonIdFromHref(l.href) === currentId) : -1;
  const index = indexById >= 0 ? indexById : list.findIndex((lesson) => normalizeHref(lesson.href) === current);
  const afterCurrent = index >= 0 ? list.slice(index + 1) : list;

  const next = afterCurrent.find((lesson) => !lesson.solved);
  if (next) return next.href;

  // Nothing unsolved after the current lesson: fall back to any unsolved one,
  // but never to the lesson we are already on (that would loop forever).
  const other = list.find((lesson, i) => !lesson.solved && i !== index);
  return other ? other.href : null;
}

/** `/learn/<slug>/courses/<id>/sprints/<id>/topics/<id>/lessons/<lessonId>/` → lessonId */
function lessonIdFromHref(href) {
  const match = /\/(?:lessons|lesson)\/([0-9a-f-]{36})/i.exec(String(href || ''));
  return match ? match[1] : null;
}

module.exports = { nextLessonHref, lessonIdFromHref, normalizeHref };
