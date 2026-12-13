# Полная инструкция: Yandex Practicum Speedrunner

Документ описывает всё: от разовой настройки macOS и Chrome до архитектуры моста,
работы с проектной работой в GitHub и диагностики. Рассчитан на человека или агента,
который запускает инструмент впервые.

> В инструкции нет личных данных: ни путей пользователя, ни аккаунтов, ни идентификаторов
> курсов. Локальные логи (`run.log`) содержат URL и названия уроков — они остаются только
> на вашей машине (см. раздел «Безопасность»).

---

## 1. Что это

CLI-утилита, которая проходит уроки Яндекс Практикума в **активной вкладке**
Google Chrome на macOS и Windows: решает задачи с кодом эталонным решением автора,
отвечает на квизы, раскрывает теорию и переходит к следующему уроку.

| ОС | Транспорт | Что нужно |
|---|---|---|
| macOS | AppleScript `javascript:` URL → `document.body.dataset` | Allow JavaScript from Apple Events + Automation |
| Windows | Chrome DevTools Protocol (`127.0.0.1:9222`) | Chrome с `--remote-debugging-port` (или `start-practicum.bat`) |

- **Плюс**: детерминированно, без LLM и без сети на каждое действие.
- **Минус**: зависит от вёрстки Практикума и от разрешений ОС/Chrome.

### Платформенные адаптеры

Общий слой (CLI, цикл, `decide.js`, `getPageState`, решение задач) не знает, какая ОС
под ним. Платформенное — только транспорт:

```mermaid
flowchart TD
  subgraph Shared["Общий код — одинаков для всех ОС"]
    CLI["cli.js<br/>флаги + env"]
    Flow["speedrun.js<br/>цикл: getPageState → chooseAction → действие"]
    Decide["decide.js<br/>таблица решений"]
    Log["run.log"]
  end

  subgraph Adapter["Адаптер платформы — единый интерфейс"]
    API["probe()<br/>evalPage(code)<br/>openUrl(url)<br/>ensureWindow(url)<br/>playSound()"]
  end

  subgraph Mac["macOS"]
    AS["lib/platform/macos.js<br/>osascript + javascript: URL"]
    SAF["afplay"]
  end

  subgraph Win["Windows"]
    CDP["lib/platform/cdp.js<br/>WebSocket → 127.0.0.1:9222"]
    PS["PowerShell beep"]
  end

  CLI --> Flow
  Flow --> Decide
  Flow --> Log
  Flow --> API
  API -->|"process.platform = darwin"| AS
  API -->|"process.platform = win32"| CDP
  AS --> ChromeM["Chrome — активная вкладка"]
  CDP --> ChromeW["Chrome — запущен с --remote-debugging-port"]
  Flow --> SAF
  Flow --> PS
```

Один вызов из флоу — две реализации:

```mermaid
sequenceDiagram
    participant F as Flow (общий)
    participant A as Адаптер
    participant M as macOS-адаптер
    participant W as Windows-адаптер
    participant C as Chrome

    F->>A: evalPage("() => ({ ... })")
    alt darwin
        A->>M: runInMain(code)
        M->>C: osascript → javascript: URL
        C-->>M: document.body.dataset
        M-->>A: JSON
    else win32
        A->>W: Runtime.evaluate по WebSocket
        W->>C: CDP
        C-->>W: result.value
        W-->>A: JSON
    end
    A-->>F: state (или { error })
    F->>F: chooseAction(state) → действие
```

Выбор адаптера: `process.platform` (`darwin` → macOS, `win32` → Windows) либо принудительно
`SPEEDRUN_TRANSPORT=macos|windows` (полезно, чтобы отладить CDP-путь с другой ОС).

---

## 2. Требования

| Что | Версия/условие |
|---|---|
| ОС | macOS (AppleScript, `afplay`) или Windows 10+ (CDP, PowerShell) |
| Node.js | ≥ 20 |
| Браузер | Google Chrome, вкладка с `practicum.yandex.ru` |
| Аккаунт | авторизованный, курс открыт |

Зависимостей npm нет: только стандартная библиотека Node.

---

## 3. Разовая настройка (без неё ничего не работает)

### 3.1 macOS: Chrome

1. Откройте меню **View → Developer**.
2. Включите **Allow JavaScript from Apple Events**.

Настройка **привязана к профилю Chrome**. Если открыли другое окно/профиль — включите
её и там, иначе увидите ошибку:

```
Выполнение JavaScript через AppleScript отключено
Executing JavaScript through AppleScript is turned off
```

### 3.2 macOS: разрешение Automation

**System Settings → Privacy & Security → Automation** → разрешить вашему терминалу
(или IDE) управлять **Google Chrome**. Без этого:

```
Not authorized to send Apple events to Google Chrome (-1743)
```

### 3.3 macOS: чтобы окно не в фокусе не тормозило прогон

Chrome режет таймеры окна, которое не в фокусе (троттлинг): шаги растягиваются с ~0.5 с
до десятков секунд, а прогон может выйти по `idle-limit`. Лечится тремя флагами браузера:

```bash
./start-chrome.command        # перезапустит Chrome с флагами и откроет Практикум
```

- `--disable-background-timer-throttling` — не растягивать таймеры скрытого окна;
- `--disable-renderer-backgrounding` — не понижать приоритет рендерера;
- `--disable-backgrounding-occluded-windows` — не считать перекрытое окно фоновым.

Скрипт идемпотентен: если флаги уже активны, он просто откроет вкладку. Проверка:

```bash
ps -Ao command= | grep -- --disable-background-timer-throttling
```

Требуется перезапуск браузера, поэтому запускайте скрипт **до** прогона. Флаги те же,
что на Windows даёт `start-practicum.bat` вместе с портом отладки.

### 3.4 Windows

Никаких разрешений ОС не нужно — только открытый порт отладки:

```bat
start-practicum.bat
```

Скрипт сам находит `chrome.exe` / `browser.exe` (Program Files, x86, LocalAppData),
поднимает `--remote-debugging-port=9222` и запускает `node speedrun.js`. Вручную:

```bat
chrome.exe --remote-debugging-port=9222 https://practicum.yandex.ru/
```

Флаг игнорируется, если браузер уже запущен: закройте **все** окна Chrome.
Порт можно сменить: `--cdp-port=<n>` или `SPEEDRUN_CDP_PORT=<n>`.

### 3.5 Проверка окружения

```bash
node speedrun.js --inspect
```

- Выход `0` и JSON состояния страницы → всё настроено.
- Выход `1` и `Preflight failed: …` → в тексте ошибки написано, что включить.

`--inspect` — единственная безопасная проверка: он ничего не нажимает.
Короткий алиас для агентов: `pnpm doctor`.

---

## 4. Запуск

```bash
node speedrun.js            # обычный прогон
node speedrun.js --yes      # неинтерактивный (то же самое, для агентов)
pnpm start                  # = node speedrun.js --yes
./start-practicum.command   # двойной клик в Finder
```

Перед запуском откройте нужный урок/спринт в **активной** вкладке Chrome.

Во время работы:

- процесс **блокирующий** — вкладку Chrome не трогать, не переключать, не закрывать;
- прогресс идёт в консоль и в `run.log` (рядом `speedrun.js`, в `.gitignore`);
- прервать — `Ctrl+C`;
- по завершении спринта играет `Glass.aiff` (отключается `--no-sound`).

### Коды выхода

| Код | Значение |
|---|---|
| `0` | успех или `--help` |
| `1` | preflight/рантайм-ошибка (мост, Chrome, разрешения) |
| `2` | неверные аргументы CLI/env |

---

## 5. Флаги

| Флаг | По умолчанию | Назначение |
|---|---|---|
| `--inspect` | — | Печать состояния страницы и таблицы интерактивных элементов (JSON), выход |
| `--status` | — | Сводка спринта из сайдбара: solved/total и список несданных уроков |
| `--click=<n>` | — | Клик по элементу № n из таблицы `--inspect` |
| `--url=<url>` | — | Открыть URL в активной вкладке **до** preflight |
| `--debounce=<ms\|a-b>` | `5000-15000` | Пауза перед задачей с кодом |
| `--max-steps=<n>` | `800` | Жёсткий лимит итераций цикла |
| `--idle-limit=<n>` | `25` | Стоп после n итераций без прогресса |
| `--cdp-port=<n>` | `9222` | Порт Chrome DevTools (Windows) |
| `--no-sound` | — | Без звука |
| `-y`, `--yes` | — | Неинтерактивный режим |
| `-h`, `--help` | — | Справка |

### Переменные окружения

Короче, чем флаги; **флаги имеют приоритет**.

| Переменная | Значения | Смысл |
|---|---|---|
| `SPEEDRUN_PACE` | `human` \| `fast` | `fast` обнуляет паузы «на человечность»: после `--url`, после квиза, перед повтором упавшего вызова моста. Ожидания, от которых зависит результат (один клик = одно решение, ожидание смены URL после `history.back()`), остаются. По умолчанию `human` |
| `SPEEDRUN_DEBOUNCE` | `0` \| `3000` \| `2000-4000` \| `off` | Пинг перед задачей с кодом: число — фиксированный, `0`/`off` — без паузы, не задано — случайные 5–15 с |
| `SPEEDRUN_MAX_STEPS` | `<n>` | Лимит итераций |
| `SPEEDRUN_IDLE_LIMIT` | `<n>` | Лимит простоя |
| `SPEEDRUN_SOUND` | `0`/`1` | Звук завершения |
| `SPEEDRUN_URL` | `<url>` | Стартовый URL |
| `SPEEDRUN_CDP_PORT` | `<n>` | Порт Chrome DevTools (Windows) |
| `SPEEDRUN_IDLE_DELAY` | `<ms>` | Базовая пауза между повторами в простое (по умолчанию 700, растёт до 3 с) |
| `SPEEDRUN_TRANSPORT` | `macos` \| `windows` | Принудительный выбор адаптера |

Неверное значение → выход с кодом `2` и именем переменной в сообщении.

Те же ключи можно держать в `.env` рядом со `speedrun.js` (файл в `.gitignore`,
шаблон — `.env.example`). Приоритет: **флаги → process.env → `.env` → дефолты**.

```bash
# .env
SPEEDRUN_DEBOUNCE=0
```

```bash
SPEEDRUN_DEBOUNCE=0 node speedrun.js          # решать сразу
SPEEDRUN_DEBOUNCE=3000 node speedrun.js       # фиксированные 3 с
SPEEDRUN_SOUND=0 SPEEDRUN_DEBOUNCE=off node speedrun.js
```

Пауза нужна как антибот-мера. `0` — максимальная скорость, но выше риск 403.

---

## 6. Как работает цикл

Порядок решений — единственный источник истины, `lib/decide.js`:

```mermaid
flowchart TD
    Start["node speedrun.js"] --> Pre{"preflight:<br/>Chrome + мост"}
    Pre -- "ошибка" --> Fail["exit 1<br/>подсказка: что включить"]
    Pre -- "ok" --> Mode{"--inspect / --click?"}
    Mode -- "да" --> Json["JSON: state + interactive"] --> Exit0["exit 0"]
    Mode -- "нет" --> Step["getPageState"]

    Step --> Decide{"chooseAction"}

    Decide -- "403" --> Back["history.back +<br/>ждать смены URL"] --> Step
    Decide -- "спринт завершён" --> Done["звук + стоп"]
    Decide -- "модалка фидбека" --> Skip["«Пропустить» внутри диалога"] --> Step
    Decide -- "видна кнопка «Далее»" --> Next["клик перехода<br/>ждём смену URL/taskId"] --> Step
    Decide -- "есть answer_panes" --> Solve["Monaco.setValue + setPanes<br/>+ «Проверить»"]
    Solve --> Solved{"задача решена?"}
    Solved -- "да" --> Next
    Solved -- "нет" --> Generic["generic-клик перехода"] --> Idle
    Decide -- "задача без ответа" --> Check["«Проверить»"] --> Step
    Decide -- "квиз" --> Quiz["выбрать ответ + submit"] --> Step
    Decide -- "теория / оверлей" --> Next
    Decide -- "ничего" --> Idle["idle++"]
    Idle --> IdleLimit{"idle ≥ limit?"}
    IdleLimit -- "нет" --> Step
    IdleLimit -- "да" --> Stop["стоп"]
```

Пункты ниже — тот же граф словами (удобно, если Mermaid не рендерится):

1. **403** на странице → `history.back()` и ожидание смены URL (не дольше `backWaitMs`,
   чтобы следующий шаг не прочитал страницу, с которой только что ушли);
2. **спринт завершён** (`currentTopicPos === topicsCount && topicSolved`) → стоп + звук;
3. **модалка фидбека** (`.modal`, `.dialog`, `[role=dialog]`, `[class*=feedback]`,
   `[class*=rating-modal]`) → «Пропустить/Позже/Не сейчас/Закрыть» **внутри** модалки;
4. **кнопка решения видна** (`.trainer-footer__solution-button`) → вперёд;
5. **есть `answer_panes`** → решаем задачу;
6. **задача без эталонного решения** → просто «Проверить»;
7. **квиз без ответа** → отвечаем и submit;
8. **теория/оверлей/«Перейти к заданию»** → вперёд;
9. иначе — generic-клик по кнопкам перехода, затем счётчик простоя.

После каждого перехода скрипт ждёт смены URL или `taskId` — опережающий клик даёт 403.

### Как решается задача с кодом

1. Redux Store ищется по React Fiber от `.trainer`:
   `store.getState().trainerReducer.task.answer_panes`.
2. Эталонный код вставляется в модели Monaco:
   `window.monaco.editor.getModels().find(m => m.uri.toString().endsWith(pane.name)).setValue(pane.content)`.
3. Состояние синхронизируется для тестового сервера (Feynman): на Fiber-узле
   `.trainer-editor__code-editor` вызывается `memoizedProps.setPanes(task.answer_panes)`.
4. Нажимается `.trainer-footer__check-button`, затем ожидается `taskSolved` или кнопка «Далее».

### Квизы

Сначала ищется правильный вариант в React Fiber (`option.is_correct || option.correct`),
иначе выбирается первый. Multi-question анкеты получают по одному ответу в каждой группе.

---

## 7. Работа агентом (рекомендованный сценарий)

Короткий цикл: сначала осмотреться, потом действовать, не ослепляя себя фоновым прогоном.

```mermaid
flowchart LR
    Task["урок / спринт открыт во вкладке"] --> Inspect["--inspect<br/>state + interactive"]
    Inspect --> Env{"preflight ok?"}
    Env -- "нет" --> Fix["включить разрешение<br/>или открыть урок"] --> Inspect
    Env -- "да" --> Known{"автомат знает этот экран?"}
    Known -- "да" --> Run["--yes в фоне<br/>читать run.log"] --> Watch{"URL сменился или<br/>спринт завершён?"}
    Watch -- "да" --> Task
    Known -- "нет" --> Click["--click=N по таблице"] --> Inspect
```

```bash
# 1. Окружение живое?
node speedrun.js --inspect            # exit 0 и JSON

# 2. Что на странице?
node speedrun.js --inspect | less     # state + interactive.elements

# 3. Один точечный клик по номеру элемента
node speedrun.js --click=12

# 4. Прогон в фоне, читать run.log
SPEEDRUN_DEBOUNCE=0 node speedrun.js --yes --max-steps=400 &
```

### Скилл или документы?

Источник истины — репозиторий: `INSTRUCTIONS.md` (полное руководство) и `AGENTS.md`
(короткая памятка). Скилл агента должен быть **тонким**: когда применять, где лежит
репозиторий, чем проверить окружение, и требование прочитать `INSTRUCTIONS.md`.
Если продублировать в скилле флаги, селекторы и порядок действий, копия устареет молча —
и агент начнёт работать по неверным селекторам.

Правила:

- **Сначала `--inspect`** (или `pnpm doctor`). Если `Preflight failed` — чинить окружение, а не код.
- **Не трогать вкладку** во время прогона.
- Прогон долгий: запускать в фоне и читать `run.log`, а не ждать в foreground.
- Лимиты: `--max-steps`, `--idle-limit`, `SPEEDRUN_DEBOUNCE`.
- Ветку/репозиторий инструмента не менять без тестов.

### Таблица элементов вместо селекторов

`--inspect` возвращает:

```json
{
  "interactive": {
    "count": 80,
    "elements": [
      { "index": 12, "tag": "button", "text": "Проверить задание" },
      { "index": 13, "tag": "a", "text": "Следующий урок", "href": "/learn/..." }
    ]
  }
}
```

Это дешёвая замена LLM-кликеру: агент видит, что нажимать, и вызывает `--click=12`.
Нумерация считается в Main World, порядок детерминирован в пределах загрузки страницы.

---

## 8. Особенности Практикума, которые уже учтены

| Ситуация | Поведение |
|---|---|
| SPA-ссылки без `href` | `.click()` по ним не навигирует — используйте `--url=<ссылку>` для входа в урок |
| Страницы теории | Redux-store не находится (нет `.trainer`), поэтому поля прогресса пустые и проверка «спринт завершён» не срабатывает; навигация идёт по DOM-кнопкам |
| 403 после быстрого клика | `history.back()` + ожидание смены URL, одиночный клик за шаг |
| Модалка оценки урока | закрывается только внутри диалога, чтобы не закрыть панель теории |
| Вёрстка «Следующий урок/Далее» | набор текстов кнопок продублирован, чтобы работало на разных экранах |
| Проектная работа | автоматика её не сдаёт — см. раздел 9 |

---

## 9. Проектная работа в GitHub (не автоматизировано)

Сдача проектной работы — единственное, что скрипт не делает: там нужен реальный код
в вашем репозитории.

1. Урок «Сдача проектной работы» копирует стартовый шаблон в ваш GitHub (приватный).
2. Склонируйте его, реализуйте проект.
3. **Добавьте `README.md`** — без него автотесты платформы отклоняют работу с текстом
   «Нет файла README.md или его название написано не заглавными буквами».
4. Сделайте репозиторий **публичным**: workflow `Tests` падает на шаге
   «Check if the repository is private».
5. Проверьте локально (для вёрстки): нет горизонтального скролла, темы переключаются,
   картинки грузятся.
6. Запушьте, дождитесь зелёного GitHub Actions.
7. В уроке: **«Проверить задание»** → статус; при ошибке — исправьте и нажмите
   **«Отправить новую версию»** → снова **«Проверить задание»**.
8. Успех — «Задание принято — отличная работа!».

GitHub Actions ≠ проверка Практикума: Actions может быть зелёным, а платформа
отклонить работу (например, из-за отсутствия README).

---

## 10. Диагностика

| Симптом | Причина / что делать |
|---|---|
| `Preflight failed: Google Chrome is not running` | Запустить Chrome с вкладкой Практикума |
| `Preflight failed: … Allow JavaScript from Apple Events` | Chrome → View → Developer → включить |
| `Выполнение JavaScript через AppleScript отключено` | То же; **настройка привязана к профилю Chrome** |
| `Preflight failed: macOS blocked automation` / `-1743` | System Settings → Privacy & Security → Automation |
| `The active tab is a chrome:// (or new tab) page` | Chrome блокирует `javascript:` на `chrome://` и новой вкладке — откройте урок |
| `Bridge error: TIMEOUT` в `run.log` | Активная вкладка не Практикум, окно закрыто или JS-из-Apple-Events выключен |
| `Address not found` / `-1719` при UI-автоматизации | Нет разрешения Accessibility; включить такие галки вручную |
| Скрипт стоит на `Idle` | Незнакомая вёрстка: смотрите `run.log`, `--inspect`, жмите нужный элемент `--click=N` |
| 403 в логе | Слишком частые клики: поднимите `SPEEDRUN_DEBOUNCE` |
| `Chrome is not reachable over the DevTools protocol` | Windows: закройте все окна Chrome и запустите `start-practicum.bat` (или с `--remote-debugging-port=9222`) |
| `unsupported platform "linux"` | Поддерживаются только macOS и Windows; принудительно: `SPEEDRUN_TRANSPORT=windows` |

Лог: `run.log` рядом с `speedrun.js`, строки с ISO-таймстампом, включая причину простоя.

---

## 10.1 Скорость

Замеры на macOS (один спринт = 66 уроков, 71 задача с кодом):

| Что | До | После |
|---|---|---|
| Один вызов моста | ~235 мс | ~177 мс (опрос AppleScript 30 мс вместо 100 мс) |
| Ожидание перехода | N вызовов по 200 мс + сон | один вызов, ожидание внутри страницы |
| Медиана шага | ~1545 мс | ~940 мс |
| Пинг перед задачей | 5–15 с × 71 ≈ 12 мин | 0 (`SPEEDRUN_DEBOUNCE=0` в `.env`) |

Рычаги по убыванию эффекта:

1. `SPEEDRUN_DEBOUNCE=0` — самая большая экономия; компенсируйте `--idle-limit`, если
   платформа начнёт отвечать 403.
2. `SPEEDRUN_PACE=fast` — снимает паузы после `--url`, после квиза и перед повтором
   упавшего вызова моста. Все внутренние таймауты и интервалы опроса живут в
   `lib/timing.js`: дефолты там человечные, режим `fast` обнуляет только паузы.
3. Ожидание перехода выполняется на странице (`async`-скрипты, мост резолвит промисы),
   а не циклом из Node.
4. `SPEEDRUN_IDLE_DELAY` (700 мс, растёт до 3 с) — пауза между повторами в простое.
5. Не держите вкладку в фоне: Chrome троттлит таймеры в неактивных вкладках, и ожидание
   внутри страницы замедляется до ~1 с на тик. Если окно должно быть не в фокусе —
   запустите браузер через `./start-chrome.command` (флаги анти-троттлинга).
6. Функции селекторов читают Redux только там, где он есть (`.trainer`), поэтому «лёгкие»
   и «тяжёлые» вызовы стоят одинаково — экономить нужно число вызовов, а не их вес.

## 11. Безопасность и приватность

- Утилита **не хранит** логины, пароли, cookie и токены: она работает с уже
  авторизованной вкладкой.
- Не передавайте `run.log` в issue/PR: там URL уроков, названия курсов и taskId.
  Файл в `.gitignore`.
- Разрешения macOS (Automation/Accessibility) выдаются конкретному терминалу — не
  включайте их «для всех».
- `--url`, `--click` и env-переменные только читают/кликают страницу Практикума;
  произвольный JS из командной строки не исполняется.
- Скриншоты и дампы страницы могут содержать личные данные аккаунта — не публикуйте их.
- Инструмент автоматизирует **ваш** учебный прогресс; массовое использование и
  распространение решений — на ваш риск и вне рамок документа.

---

## 12. Разработка и тесты

```bash
node --test test/*.test.js   # node:test, без зависимостей
npm run lint                 # node --check: speedrun.js, lib/*.js, lib/platform/*.js
```

Платформенные адаптеры покрыты тестами без живой ОС: CDP-клиент принимает `fetch` и
`WebSocket`, macOS/Windows-адаптеры — инъекцию `evalPage`/`countWindows`.

Правила:

- новые функции `lib/*` — сначала падающий тест (TDD);
- `lib/bridge-code.js` нельзя править «на глаз»: он склеивает код в одну строку и обязан
  сохранять строковые литералы (`'https://…'`, двойные пробелы);
- `test/page-scripts.test.js` проверяет через `vm.Script`, что все инжектируемые в страницу
  скрипты валидны после склейки;
- DOM-скрипты внутри `speedrun.js` юнит-тестами не покрываются — проверяются `--inspect`
  на живой странице.

CI (GitHub Actions): `npm run lint` + `npm test` на push в `main` и на PR.

---

## 13. Структура

```
speedrun.js              CLI, состояние страницы, цикл прохождения (async)
lib/platform/index.js    выбор адаптера по process.platform
lib/platform/macos.js    AppleScript-мост в Main World
lib/platform/windows.js  адаптер на Chrome DevTools Protocol
lib/platform/cdp.js      клиент CDP: listTargets / pickTarget / evaluate
lib/cli.js               флаги, env, справка
lib/decide.js        таблица решений (чистая функция)
lib/bridge-code.js   безопасная склейка кода в одну строку
lib/preflight.js     проверка Chrome/разрешений и подсказки
test/                node:test
AGENTS.md            краткая памятка для агентов
README.md            краткий обзор и быстрый старт
run.log              лог прогона (в .gitignore)
```

---

## 14. Ограничения

- Только macOS и только Google Chrome.
- Зависит от текущей вёрстки Практикума: селекторы могут устареть.
- Проектные работы и задания с ручной проверкой не автоматизируются.
- Проверка «спринт завершён» не работает на страницах теории (нет Redux-store) —
  прогон останавливается по `--idle-limit` или `--max-steps`.
- Никакой гарантии, что платформа не изменит поведение: инструмент — надстройка над
  вашим аккаунтом, а не официальный клиент.

---

## 15. Credits

Идеи Windows-части (CDP вместо AppleScript, автопоиск браузера, статус спринта)
взяты из [DLqwerty/practicum-bot](https://github.com/DLqwerty/practicum-bot).
Код написан заново под Node.js без внешних зависимостей: структура, адаптеры,
тесты и документация здесь свои.

---

## 12. Быстрый режим (проверено замером)

Три вещи — и прогон идёт на максимальной скорости. Все три нужны: без флагов Chrome
шаги растягиваются с ~0.5 с до минут, без `.env` — пинг 5–15 с на каждую задачу.

```bash
# 1. .env рядом со speedrun.js
SPEEDRUN_PACE=fast
SPEEDRUN_DEBOUNCE=0

# 2. Chrome без троттлинга (один раз, вкладки вернутся)
./start-chrome.command

# 3. Прогон
node speedrun.js --yes --no-sound --idle-limit=40
```

`--idle-limit=40` — запас на медленную гидратацию SPA, чтобы прогон не вышел по
простою. `SPEEDRUN_IDLE_DELAY=0` ускоряет только простой (не рабочие шаги) и повышает
риск упереться в этот лимит.

**Не трогайте `lib/timing.js`.** Там таймауты, от которых зависит результат: один клик =
одно решение (иначе можно перескочить урок) и ожидание смены URL после `history.back()`.
Их обнуление даёт пропущенные уроки, а не скорость. Паузы «на человечность» уже
вынесены в `SPEEDRUN_PACE=fast` — это единственный правильный рычаг.

Замер (спринт 6, macOS, 90 задач): **203 шага за 332 с = 1.64 с на шаг**, 1 строка
`Idle` за весь прогон, 0 ошибок моста, 0 пропущенных уроков.
