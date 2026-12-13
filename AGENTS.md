# AGENTS.md

Инструкции для AI-агентов, которые запускают этот репозиторий.

## Что это

Автопрохождение спринтов Яндекс Практикума в **активной вкладке** Google Chrome на macOS и Windows.
Код исполняется в Main World страницы. Транспорт — платформенный адаптер (`lib/platform/`):
macOS — AppleScript `javascript:` URL, Windows — Chrome DevTools Protocol на `127.0.0.1:9222`.
Общий цикл от платформы не зависит.

## Быстрый запуск

```bash
cd path/to/practicum-speedrunner
pnpm doctor                     # = node speedrun.js --inspect: мост видит страницу? (JSON, exit 0)
node speedrun.js --status       # сводка спринта: solved/total + несданные уроки
node speedrun.js --yes          # запустить прохождение (блокирующий процесс)
```

Полное описание флагов, env, архитектуры и диагностики — в `INSTRUCTIONS.md`.

`pnpm start` = `node speedrun.js --yes`.

## Правила для агента

1. **Сначала `--inspect`.** Если он падает с `Preflight failed`, чинить окружение по тексту подсказки, а не код:
   - macOS: Chrome не запущен → открыть вкладку Практикума; `Allow JavaScript from Apple Events`
     → Chrome → View → Developer; `macOS blocked automation` → Privacy & Security → Automation;
   - Windows: `Chrome is not reachable over the DevTools protocol` → закрыть все окна Chrome
     и запустить `start-practicum.bat` (он поднимает `--remote-debugging-port=9222`).
2. **Не трогать вкладку Chrome**, пока идёт прогон: любой фокус/навигация ломает мост.
   Мост один на вкладку, поэтому диагностика (`--inspect`, пробники через
   `lib/platform`) во время прогона невозможна: либо она, либо прогон. Гасить прогон
   ради проверки страницы = потерять прогресс — дождитесь его выхода или лимита.
3. Процесс блокирующий и долгий (минуты). Запускать в фоне и читать `run.log`, а не ждать в foreground с коротким таймаутом.
4. Аргументы для ограничения работы: `--max-steps=<n>`, `--idle-limit=<n>`, `--debounce=0`, `--no-sound`.
   Короткая форма через env: `SPEEDRUN_DEBOUNCE=0` (решать сразу), `SPEEDRUN_DEBOUNCE=3000` (фиксированный пинг), `SPEEDRUN_DEBOUNCE=2000-4000`, `SPEEDRUN_MAX_STEPS`, `SPEEDRUN_IDLE_LIMIT`, `SPEEDRUN_SOUND=0`.
   Быстрый режим целиком — `SPEEDRUN_PACE=fast` (обнуляет паузы «на человечность», таймауты в `lib/timing.js` остаются). CLI-флаги перекрывают env.
5. Если автоматика застряла на незнакомой вёрстке: `--inspect` печатает таблицу `interactive` (пронумерованные видимые кнопки/ссылки), `--click=<n>` нажимает элемент по номеру. Это дешёвая замена LLM-кликеру.
6. Коды выхода: `0` — успех/справка, `1` — preflight или рантайм-ошибка, `2` — неверные аргументы.
7. Не править `lib/bridge-code.js` «на глаз»: склейка в одну строку должна сохранять строковые литералы (есть тесты).

## Проверка изменений

```bash
node --test test/*.test.js
npm run lint
```

TDD обязателен для `lib/*`: тесты в `test/` пишутся первыми. DOM-скрипты внутри `speedrun.js` юнит-тестами не покрываются — изменения там проверяются через `--inspect` на живой странице.
