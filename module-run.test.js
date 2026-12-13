const test = require('node:test');
const assert = require('node:assert/strict');
const { createModuleRun } = require('./module-run');
const { classify, submit } = require('./submission');
const { matchProject } = require('./projectflow');
const { hasGeneratorNote } = require('./llm');
const { submitUrl: url } = Object.values(require('./projects.json'))[0];
const first = { url: url.replace(/lessons\/.+/, 'lessons/first/') };
const last = { ...first, topicsCount: 9, currentTopicPos: 9, topicSolved: true };
const outline = 'Введение\n1/1\nПроектная работа\n2/3\nОбратная связь\n0/1';
function scenario(state, code = 0) {
  const events = [];
  const next = createModuleRun({
    rememberLesson: () => events.push('lesson'),
    getStatus: () => ({ state }),
    collectRequirements: () => { events.push('requirements'); return 'assignment.md'; },
    runProjectFlow: (_, options) => { events.push(options); return code; },
  });
  return { next, events };
}

test('lessons → submission → acceptance → final quiz → stable completion', () => {
  const { next, events } = scenario('ready');
  assert.equal(next({ ...first, title: 'Проектная работа' }), 'lesson');
  assert.equal(next({ url, hasQuiz: true, solBtnVisible: true }), 'wait');
  assert.equal(next({ url, hasQuiz: true }), 'quiz');
  assert.deepEqual(events, ['lesson','requirements',{requirements:'assignment.md', resume:false}]);
  assert.equal(next({ ...last, hasQuiz: true, hasSkipFeedbackBtn: true }), 'quiz');
  assert.equal(next(last), 'wait');
  assert.equal(next(last), 'complete');
});
test('unfinished topics take priority over ready submission', () => {
  const { next, events } = scenario('ready');
  assert.deepEqual(next({url, outline: outline.replace('1/1','0/1')}), {topic:'Введение'});
  assert.deepEqual(events, []);
  assert.throws(() => scenario('ready').next({url}), /Прогресс/);
});
test('resume pending without preparing again, accepted does not submit', () => {
  const pending = scenario('pending');
  assert.equal(pending.next({url}), 'wait');
  assert.deepEqual(pending.events, [{resume:true,requirements:undefined}]);
  const accepted = scenario('accepted');
  accepted.next({url});
  assert.equal(accepted.next({url}), 'lesson');
  assert.deepEqual(accepted.events, []);
});
test('failed child and unknown status never advance', () => {
  assert.throws(() => scenario('ready',1).next({url,outline}), /не принят/);
  const {next} = scenario('unknown');
  assert.equal(next({url}), 'wait');
  assert.throws(() => next(first), /изменилась/);
});
test('exact URL and sprint boundary', () => {
  assert.ok(matchProject(url+'?x=1'));
  assert.equal(matchProject(url+'other'),null);
  assert.equal(matchProject(url.replace('practicum.yandex.ru','example.org')),null);
  const {next} = scenario('ready');
  next(first);
  assert.throws(() => next({url:url.replace(/sprints\/\d+/, 'sprints/1')}), /спринта/);
  assert.throws(() => next({...first,title:'Сдача проектной работы'}), /projects.json/);
});
test('explicit review states', () => {
  for (const [status,state] of [['Задание принято!', 'accepted'],['Работа не принята','failed'],['Работа на проверке','pending'],['Проверено','unknown'],['','unknown'],['Отличная работа','unknown']]) {
    assert.equal(classify({status}),state);
  }
  assert.equal(classify({status:'',controls:['Проверить задание']}),'ready');
});
test('check, wait for autotest, submit and confirm exactly once', () => {
  const pages = [
    {controls:['Проверить задание']}, {controls:['Проверить задание']}, {state:'pending'},
    {controls:['Сдать работу']}, {dialog:true,controls:['Отправить']}, {state:'pending'}
  ];
  const actions = [];
  assert.ok(submit({},()=>{},()=>pages.shift(), (_,label)=>{actions.push(label);return true;}));
  assert.deepEqual(actions,['checklist','Проверить задание','Сдать работу','Отправить']);
});
test('missing button and changed tab cannot confirm submission', () => {
  for (const page of [{state:'unknown'},{offPage:true}]) {
    assert.equal(submit({},()=>{},()=>page,()=>assert.fail()),false);
  }
});
test('reject generation notes', () => {
  assert.ok(hasGeneratorNote('// DeepSeek: solution'));
  assert.ok(hasGeneratorNote('<!-- Сгенерировано ИИ -->'));
  assert.equal(hasGeneratorNote('const main = true;'),false);
});

test('reader → trainer → project reader stays within the original sprint', () => {
  const {next, events} = scenario('ready');
  const trainer = url.replace('/learn/', '/trainer/').replace(/courses\/.*\/lessons\//, 'lesson/');
  const exercise = trainer.replace(/lesson\/.+/, 'lesson/exercise/');
  assert.equal(next(first), 'lesson');
  assert.equal(next({url:exercise}), 'lesson');
  assert.throws(() => next({url:exercise,sprintId:999}), /спринта/);
  assert.deepEqual(next({url:trainer}), {reader:url});
  assert.deepEqual(events, ['lesson','lesson']);
  assert.equal(next({url,outline}), 'wait');
  assert.equal(events[2], 'requirements');
});

test('collect project lessons and reuse the generated snapshot without bundled checklists', t => {
  const fs = require('node:fs');
  const { collectRequirements, readRequirements } = require('./projectflow');
  const spec = matchProject(url);
  const topic = new URL(url).pathname.split('/lessons/')[0];
  const notes = { [topic]: { assignment: { url:first.url, text:'Описание проекта' } } };
  const page = { url, text:'Сдача проекта', links:[] };
  const bridge = require('./runner');
  t.mock.method(bridge, 'runInMain', () => page);
  let snapshot;
  t.mock.method(fs, 'mkdirSync', () => {});
  t.mock.method(fs, 'writeFileSync', (file, text) => { snapshot = {file, text}; });
  assert.throws(() => collectRequirements(spec, notes), /Чек-лист/);
  assert.equal(snapshot, undefined);
  notes[topic].checklist = { url:first.url, text:'Критерии проверки' };
  const file = collectRequirements(spec, notes);
  assert.ok(file.endsWith('/work/project-requirements-' + spec.name + '.md'));
  t.mock.method(fs, 'existsSync', path => path === snapshot.file);
  t.mock.method(fs, 'readFileSync', () => snapshot.text);
  const text = readRequirements(spec);
  assert.match(text, /Описание проекта[\s\S]+Критерии проверки[\s\S]+Сдача проекта/);
  assert.throws(() => readRequirements({name:'other'}), /Нет требований/);
});

test('collect checklist headings with a hyphen, space or no separator', t => {
  const { rememberLesson } = require('./projectflow');
  const text = 'Критерии проверки проекта. '.repeat(5);
  t.mock.method(require('./runner'), 'runInMain', () => ({ url: first.url, text }));
  for (const heading of ['Чек-лист', 'Чек лист', 'Чеклист к проекту']) {
    const notes = {};
    rememberLesson({ ...first, heading }, notes);
    assert.equal(Object.values(notes)[0]?.checklist?.text, text, heading);
  }
});
