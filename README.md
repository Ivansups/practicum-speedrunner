# Yandex Practicum Speedrunner

Утилита для автоматического прохождения спринтов и курсов Яндекс Практикума через Google Chrome на **macOS и Windows**.

> Полная инструкция — [INSTRUCTIONS.md](./INSTRUCTIONS.md): настройка разрешений, флаги,
> env, архитектура, работа агентом, диагностика, безопасность.

Работает в **Main World** активной вкладки. Транспорт подменяется адаптером:

| ОС | Как исполняется JS | Настройка |
|---|---|---|
| macOS | AppleScript `javascript:` URL, ответ из `dataset` | разрешения Chrome/macOS |
| Windows | Chrome DevTools Protocol на `127.0.0.1:9222` | запуск браузера с `--remote-debugging-port` |

Скрипт берёт эталонные решения из Redux Store, вставляет их в Monaco, синхронизирует состояние тестового сервера, отвечает на квизы, раскрывает теорию и переходит к следующему уроку.

---

## Требования

- macOS или Windows 10+
- Node.js ≥ 20
- Google Chrome (или Яндекс.Браузер) с открытой вкладкой `practicum.yandex.ru`

## Разовая настройка — macOS

Без этих двух разрешений скрипт не увидит страницу:

1. **Google Chrome → View → Developer → Allow JavaScript from Apple Events** — включить.
2. **Системные настройки → Privacy & Security → Automation** — разрешить Terminal (или ваш терминал/IDE) управлять **Google Chrome**.

Настройка Chrome привязана к профилю: в другом окне/профиле её нужно включить отдельно.

### Чтобы прогон не замедлялся в фоне

Chrome режет таймеры окна, которое не в фокусе, и шаги растягиваются с ~0.5 с до минут.
Запуск через `start-chrome.command` снимает это тремя флагами
(`--disable-background-timer-throttling`, `--disable-renderer-backgrounding`,
`--disable-backgrounding-occluded-windows`):

```bash
./start-chrome.command        # перезапустит Chrome с флагами и откроет Практикум
```

Скрипт идемпотентен: если флаги уже активны, он просто откроет вкладку. Проверка вручную:

```bash
ps -Ao command= | grep -- --disable-background-timer-throttling
```

## Разовая настройка — Windows

Достаточно запускать Chrome через `start-practicum.bat`: он находит браузер, поднимает
порт отладки и только потом стартует бота. Вручную это выглядит так:

```bat
chrome.exe --remote-debugging-port=9222 https://practicum.yandex.ru/
```

Флаг игнорируется, если браузер уже запущен: закройте **все** окна Chrome и попробуйте снова.

Проверить, что всё настроено:

```bash
pnpm doctor            # = node speedrun.js --inspect
```

Команда печатает JSON состояния страницы (текущая тема, урок, задача, видимость кнопок) плюс `interactive` — пронумерованную таблицу видимых кликабельных элементов (`index`, `tag`, `text`, `href`). Если вместо JSON выводится `Preflight failed` — следуйте подсказке в тексте ошибки.

Если автоматика застряла на неизвестной вёрстке, номер элемента из этой таблицы можно нажать вручную, без LLM и без DevTools:

```bash
node speedrun.js --inspect              # нашли нужный элемент, например index 12
node speedrun.js --click=12             # кликнули именно его
```

---

## Запуск

```bash
# из папки проекта
node speedrun.js

# или через pnpm
pnpm start

# или двойным кликом
./start-practicum.command   # macOS
start-practicum.bat         # Windows (сам поднимает порт 9222)
```

Откройте нужный урок/спринт в активной вкладке Chrome и запустите скрипт. Процесс блокирующий: вкладку Chrome во время работы трогать нельзя. Прервать — `Ctrl+C`.

При завершении спринта скрипт играет `Glass.aiff` и пишет итог в консоль и `run.log`.

### Флаги

| Флаг | По умолчанию | Назначение |
|---|---|---|
| `--inspect` | — | Напечатать состояние страницы и таблицу интерактивных элементов (JSON) и выйти |
| `--click=<n>` | — | Кликнуть элемент с номером `n` из таблицы `--inspect` |
| `--url=<url>` | — | Открыть URL в активной вкладке перед стартом |
| `--debounce=<ms\|a-b>` | `5000-15000` | Случайная пауза перед решением задачи (антибот) |
| `--max-steps=<n>` | `800` | Жёсткий лимит итераций |
| `--idle-limit=<n>` | `25` | Остановиться после n итераций без прогресса |
| `--no-sound` | — | Не играть звук по завершении |
| `-y`, `--yes` | — | Неинтерактивный режим |
| `-h`, `--help` | — | Справка |

Примеры:

```bash
node speedrun.js --debounce=0 --max-steps=50     # быстрый прогон без пауз
node speedrun.js --inspect --url=https://practicum.yandex.ru/courses/123
```


Самый быстрый режим (проверено замером: 90 задач за 5.5 мин, ~1.6 с на шаг):

```bash
# .env: SPEEDRUN_PACE=fast и SPEEDRUN_DEBOUNCE=0
./start-chrome.command                              # Chrome без троттлинга
node speedrun.js --yes --no-sound --idle-limit=40
```

Подробно и с объяснением каждого рычага — INSTRUCTIONS.md §12.

Всё «быстро» держите в `.env` рядом со скриптом (файл в `.gitignore`): `SPEEDRUN_PACE=fast`,
`SPEEDRUN_DEBOUNCE=0`, `SPEEDRUN_IDLE_DELAY=0`. Дефолты в коде при этом остаются
человечными — паузы как у живого пользователя.

Коды выхода: `0` — успех, `1` — preflight/рантайм-ошибка, `2` — неверные аргументы.

### Переменные окружения (короче, чем флаги)

| Переменная | Значение | Назначение |
|---|---|---|
| `SPEEDRUN_DEBOUNCE` | `0` \| `3000` \| `2000-4000` \| `off` | Пауза перед задачей с кодом: число — фиксированный пинг, `0`/`off` — решать сразу, не задано — случайные 5–15 с |
| `SPEEDRUN_MAX_STEPS` | `<n>` | Лимит итераций |
| `SPEEDRUN_IDLE_LIMIT` | `<n>` | Лимит простоя |
| `SPEEDRUN_SOUND` | `0`/`1` | Звук по завершении |
| `SPEEDRUN_URL` | `<url>` | Открыть URL перед стартом |

```bash
SPEEDRUN_DEBOUNCE=0 node speedrun.js          # без паузы, решать сразу
SPEEDRUN_DEBOUNCE=3000 node speedrun.js       # фиксированные 3 с
SPEEDRUN_DEBOUNCE=off SPEEDRUN_SOUND=0 node speedrun.js
```

Те же значения можно положить в `.env` рядом со `speedrun.js` (файл в `.gitignore`,
шаблон — `.env.example`). Приоритет: флаги → переменные окружения → `.env` → дефолты.

Флаги командной строки перекрывают переменные окружения.

---

## Как это работает

Порядок решений (`lib/decide.js`) — единственный источник истины для цикла:

1. страница 403 → `history.back()` и пауза;
2. спринт завершён (последняя тема решена) → стоп + звук;
3. висит модалка фидбека → «Пропустить»/«Позже» (только внутри `.modal/.dialog`, чтобы не закрыть теорию);
4. видна кнопка «Далее»/«Следующий урок» → шаг вперёд;
5. есть `answer_panes` → решаем задачу;
6. задача без эталонного решения → просто «Проверить»;
7. квиз без ответа → отвечаем и жмём submit;
8. теория/оверлей → двигаемся вперёд;
9. иначе — generic-клик по кнопкам перехода, затем счётчик простоя.

Ключевые точки интеграции:

- **Redux Store** ищется по React Fiber от `.trainer` → `store.getState().trainerReducer.task.answer_panes`.
- **Monaco** обновляется через `window.monaco.editor.getModels().find(m => m.uri.toString().endsWith(pane.name)).setValue(pane.content)`.
- **Тестовый сервер Feynman** требует ещё и `memoizedProps.setPanes(task.answer_panes)` на Fiber компонента `.trainer-editor__code-editor`.
- **Кнопки**: `.trainer-footer__check-button` (Проверить), `.trainer-footer__solution-button` (Далее/Следующий урок), `.next-lesson-control__button`, `.theory-panel__theory-close-button`.
- После каждого перехода скрипт ждёт смены URL или `taskId` — опережающий клик даёт 403.

### Структура

```
speedrun.js              # CLI, состояние страницы, цикл прохождения
lib/platform/index.js    # выбор адаптера: darwin → macos, win32 → windows
lib/platform/macos.js    # AppleScript-мост в Main World
lib/platform/windows.js  # адаптер на Chrome DevTools Protocol
lib/platform/cdp.js      # клиент CDP: listTargets / pickTarget / evaluate
lib/cli.js               # разбор аргументов
lib/decide.js      # таблица решений (чистая функция, покрыта тестами)
lib/bridge-code.js # безопасная склейка кода в одну строку для javascript: URL
lib/preflight.js   # проверка Chrome/разрешений и подсказки по ошибкам
test/                    # node:test
run.log                  # лог прогона (в .gitignore)
```

---

## Диагностика

| Симптом | Что делать |
|---|---|
| `Preflight failed: Google Chrome is not running` | Запустить Chrome с вкладкой Практикума |
| `Preflight failed: Allow JavaScript from Apple Events` | Chrome → View → Developer → Allow JavaScript from Apple Events |
| `Preflight failed: macOS blocked automation` | System Settings → Privacy & Security → Automation |
| `Bridge error: TIMEOUT` в логе | Активная вкладка не Практикум или Chrome-окно закрыто |
| `The active tab is a chrome:// (or new tab) page` | Chrome блокирует `javascript:` на `chrome://`/новой вкладке — откройте урок Практикума |
| Скрипт стоит на `Idle` | Скорее всего новая вёрстка: кнопка перехода не совпала с селекторами — смотрите `run.log` |

---

## Разработка

```bash
node --test test/*.test.js   # тесты (node:test, без зависимостей)
npm run lint                 # node --check по всем исходникам
```

CI (`.github/workflows/ci.yml`) прогоняет lint и тесты на пуш в `main` и на PR.

## Credits

Идеи для Windows-транспорта (CDP, поиск браузера, статус спринта) взяты из проекта
[DLqwerty/practicum-bot](https://github.com/DLqwerty/practicum-bot). Код написан заново
под Node.js: зависимости, структура и тесты здесь свои.

## Дисклеймер

Инструмент автоматизирует личный прогресс в обучающем аккаунте и не предназначен для распространения решений. Используйте на свой риск: внутренние структуры Практикума (Redux, классы DOM) могут измениться в любой момент.
