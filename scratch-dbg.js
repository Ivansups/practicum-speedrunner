const { runInMain } = require('/Users/ivanklimov/Documents/GitHub/practicum-speedrunner/runner.js');
const res = runInMain(`() => {
  const main = document.querySelector('main') || document.body;
  const text = (main.innerText || '').split('\\n').map(s => s.trim()).filter(Boolean);
  const links = Array.from(main.querySelectorAll('a')).map(a => ({ text: (a.innerText||'').trim().slice(0,60), href: a.getAttribute('href') }));
  return { lines: text.slice(0, 120), links: links.slice(0, 20) };
}`);
console.log(JSON.stringify(res, null, 2).slice(0, 6000));
