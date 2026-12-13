const flow = require('./projectflow');
const { loadProjects } = require('./projects');

function createModuleRun({ getStatus, collectRequirements = flow.collectRequirements,
  runProjectFlow = flow.runProjectFlow, rememberLesson = flow.rememberLesson }) {
  const notes = {};
  const accepted = new Set();
  let sprint;
  let course;
  let redirected;
  let unknown = 0;
  let waiting;
  let finalPage;
  let visitedLesson = false;
  let returning = false;

  return function next(page) {
    const path = flow.pageKey(page.url);
    if (!path) throw new Error('Откройте Практикум в активной вкладке Chrome.');
    // Trainer URLs omit the sprint, so retain the reader's ID across transitions.
    const trainer = path.match(/^\/trainer\/([^/]+)\/lesson\/([^/]+)$/);
    const slug = path.match(/^\/(?:learn|trainer)\/([^/]+)/)?.[1];
    const current = path.match(/\/sprints\/([^/]+)/)?.[1] ||
      (trainer && page.sprintId != null ? String(page.sprintId) : null);
    if ((course && slug !== course) || (sprint && current !== sprint && !(trainer && !current))) {
      throw new Error('Вкладка вышла за пределы спринта.');
    }
    sprint ||= current;
    course ||= slug;
    if (trainer) {
      const match = Object.values(loadProjects()).find(spec =>
        spec.lessonId === trainer[2] && flow.pageKey(spec.submitUrl)?.startsWith('/learn/' + slug + '/'));
      if (match) {
        if (redirected === path) throw new Error('Не удалось открыть урок сдачи.');
        if (sprint && !flow.pageKey(match.submitUrl).includes('/sprints/' + sprint + '/')) {
          throw new Error('Проект из другого спринта.');
        }
        redirected = path;
        return { reader: match.submitUrl };
      }
    }
    redirected = null;
    const project = flow.matchProject(page.url);
    if (waiting && waiting !== project?.name) throw new Error('Страница сдачи изменилась во время проверки.');
    if (project && !accepted.has(project.name)) {
      waiting = project.name;
      const { state } = getStatus(project);
      if (state === 'unknown') {
        if (++unknown > 10) throw new Error('Не удалось определить статус проекта.');
        return 'wait';
      }
      unknown = 0;
      if (state === 'ready') {
        const progress = previousTopics(page.outline || '');
        if (progress.missing) {
          if (returning) throw new Error('Не удалось вернуться к теме ' + progress.missing);
          waiting = null;
          returning = true;
          return { topic: progress.missing };
        }
        if (!visitedLesson && !progress.known) {
          throw new Error('Прогресс предыдущих тем неизвестен. Откройте первый урок спринта.');
        }
      }
      if (state !== 'accepted') {
        const resume = state === 'pending' || state === 'failed';
        if (!resume && state !== 'ready') throw new Error('Неизвестный статус проекта');
        const requirements = resume ? undefined : collectRequirements(project, notes);
        if (!resume && !requirements) throw new Error('Не удалось получить требования проекта.');
        const code = runProjectFlow(project, { requirements, resume });
        if (code === 2) return 'wait';
        if (code !== 0) throw new Error('Проект не принят. Проверьте журнал сдачи.');
      }
      accepted.add(project.name);
      waiting = null;
      return 'wait'; // Re-read the DOM after review before handling the final questions.
    }
    if (!project) {
      if (page.submissionPanel || [page.title, page.lessonName, page.heading].some(t =>
        /сдача\s+проектной\s+работы|защита\s+проекта/i.test(t || ''))) {
        throw new Error('Добавьте страницу сдачи в projects.json: ' + page.url);
      }
      if (trainer || path.includes('/lessons/')) {
        returning = false;
        visitedLesson = true;
        rememberLesson(page, notes);
      }
    }
    if (page.hasQuiz) {
      finalPage = null;
      return 'quiz';
    }
    if (page.topicsCount > 0 && page.currentTopicPos === page.topicsCount && page.topicSolved &&
        !page.unexpandedCount && (!page.nextLessonBtnVisible || page.nextSprint) && !page.hasGoToTaskBtn) {
      if (finalPage === path) return 'complete';
      finalPage = path;
      return 'wait';
    }
    finalPage = null;
    return 'lesson';
  };
}

function previousTopics(outline) {
  const lines = outline.split(/\n/).map(line => line.trim()).filter(Boolean);
  const end = lines.findIndex(line => /^проектная работа$/i.test(line));
  let known = false;
  for (let i = 1; i < end; i++) {
    const count = lines[i].match(/^(\d+)\s*\/\s*(\d+)$/);
    if (!count) continue;
    known = true;
    if (+count[1] < +count[2]) return { known, missing: lines[i - 1] };
  }
  return { known };
}

module.exports = { createModuleRun, previousTopics };
