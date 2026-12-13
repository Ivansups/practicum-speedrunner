const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const cp = require('node:child_process');
const project = Object.values(require('./projects.json'))[0];
test('run actual bridge scripts against a simulated Practicum page', t => {
  let clicks = 0;
  const button = {
    innerText: 'Проверить задание', getClientRects: () => [1],
    getAttribute: () => null, click: () => clicks++
  };
  const body = {
    innerText: 'Задание\nРевью\nШаг 2/3\nСдача проектной работы',
    dataset:{}, setAttribute(){}, querySelectorAll:()=>[]
  };
  const document = {
    body, title: 'Яндекс Практикум',
    querySelector: s => s === '.lesson__homework' ? body : null,
    querySelectorAll: s => s.startsWith('button') ? [button] : []
  };
  const location = new URL(project.submitUrl);
  const context = { location, document, window:{location}, getComputedStyle:()=>({}) };
  t.mock.method(cp,'execFileSync', (cmd, args) => {
    assert.equal(cmd,'osascript');
    vm.runInNewContext(args[2],context,{microtaskMode:"afterEvaluate"});
    return body.dataset.bridgeRes;
  });
  const { getStatus, inspect } = require('./submission');
  const { getPageState } = require('./speedrun');
  assert.equal(getPageState(require('./lib/platform/macos').createMacosPlatform()).url, project.submitUrl);
  assert.equal(getStatus(project).state,'ready');
  assert.equal(inspect(project,'Проверить задание'),true);
  location.pathname += 'other';
  assert.equal(getStatus(project).state,'unknown');
  assert.ok(inspect(project,'Проверить задание').offPage);
  assert.equal(clicks,1);
});
