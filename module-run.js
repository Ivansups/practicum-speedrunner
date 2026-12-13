const flow = require('./projectflow');

function createModuleRun({ getStatus, collectRequirements = flow.collectRequirements,
  runProjectFlow = flow.runProjectFlow, rememberLesson = flow.rememberLesson }) {
  const notes = {};
  const accepted = new Set();
  let sprint;
  let unknown = 0;
  let waiting;
  let finalPage;
  let visitedLesson = false;
  let returning = false;

  return function next(page) {
    const path = flow.pageKey(page.url);
    if (!path) throw new Error('Откройте Практикум в активной вкладке Chrome.');
    const current = path.match(/^.*?\/sprints\/[^/]+/)?.[0];
    if (sprint && current !== sprint) throw new Error('Вкладка вышла за пределы спринта.');
    sprint ||= current;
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
      if (path.includes('/lessons/')) {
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
