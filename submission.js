const { runInMain } = require('./runner');

function classify({ status, controls = [] }) {
  if (/не принят|не прошл[аои]? проверку|тесты не пройдены|исправьте код|нет workflow|на доработк|нужно исправить/i.test(status)) return 'failed';
  if (/на проверке|отправлен[ао]? на (?:проверку|ревью)|(?:работа|проект|задание) на ревью|проверяем (?:работу|задание)|ид[её]т проверка|ожидает проверки/i.test(status)) return 'pending';
  if (controls.some(t => ['Сдать работу','Отправить на проверку','Проверить задание'].includes(t))) return 'ready';
  if (/(?:^|\n)\s*(?:ваш[ае]? )?(?:задание|работа|проект|проектная работа) (?:успешно )?(?:принят[ао]?|зачт[её]н[ао]?)(?:[.!\s]|$)/i.test(status)) return 'accepted';
  return controls.includes('Отправить новую версию') ? 'ready' : 'unknown';
}

function inspect(project, action = '') {
  const path = new URL(project.submitUrl).pathname.replace(/\/$/, '');
  return runInMain(`() => {
    if (location.protocol !== 'https:' || location.host !== 'practicum.yandex.ru' ||
        location.pathname.replace(/\\/$/, '') !== ${JSON.stringify(path)}) return { offPage: true };
    const action = ${JSON.stringify(action)};
    if (action === 'refresh') { setTimeout(() => location.reload(), 300); return true; }
    const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
    const panel = document.querySelector('.lesson__homework') || document.body;
    const dialog = Array.from(document.querySelectorAll('[role=dialog], .modal, dialog[open]'))
      .find(el => visible(el) && /отправ|сдать|проверку/i.test(el.innerText));
    const buttons = Array.from((dialog || document).querySelectorAll('button, a, [role=button]')).filter(visible);
    const label = el => el.innerText.trim();
    if (action === 'checklist') {
      const quiz = Array.from(panel.querySelectorAll('.quiz')).find(q => visible(q) && /чек[- ]?лист/i.test(q.innerText));
      const yes = quiz && Array.from(quiz.querySelectorAll('label')).find(el => /^Да(?:[, .!]|$)/i.test(label(el)));
      const radio = yes?.querySelector('input[type=radio]');
      if (radio && !radio.checked) radio.click();
      return true;
    }
    if (action) {
      const button = buttons.find(el => label(el) === action && !el.disabled && el.getAttribute('aria-disabled') !== 'true');
      if (!button) return false;
      button.click();
      return true;
    }
    const messages = Array.from(document.querySelectorAll('.review-status, [class*=review-status], .errors, [role=alert]'))
      .filter(visible).map(label).join('\\n');
    const status = messages || panel.innerText.split('Мои курсы').pop().split('Сдача проектной работы')[0].slice(0, 3000);
    return { status, controls: buttons.map(label), dialog: !!dialog };
  }`);
}

function getStatus(project) {
  const page = inspect(project);
  if (!page || page.error || page.offPage) return { state: 'unknown', ...page };
  return { ...page, state: classify(page) };
}

function submit(project, pause, read = getStatus, click = inspect) {
  const clicked = new Set();
  for (let i = 0; i < 45; i++) {
    const page = read(project);
    if (page.offPage) return false;
    if (page.state === 'accepted') return true;
    if (page.state === 'pending' && !page.dialog) {
      if (!clicked.has('falseПроверить задание') || clicked.size > 1) return true;
      pause(2);
      continue;
    }
    const labels = page.dialog ? ['Да, отправить','Подтвердить','Отправить','Сдать работу','Да']
      : ['Сдать работу','Отправить на проверку','Проверить задание','Отправить новую версию'];
    const action = labels.find(label => page.controls?.includes(label));
    const key = String(!!page.dialog) + action;
    if (action && !clicked.has(key)) {
      if (!page.dialog && !clicked.size) click(project, 'checklist');
      if (click(project, action) === true) {
        console.log('Практикум → ' + action);
        clicked.add(key);
      }
    }
    pause(2);
  }
  return read(project).state === 'pending';
}

module.exports = { classify, getStatus, submit, inspect };
