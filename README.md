# Yandex Practicum Speedrunner

Утилита для сверхбыстрого автоматического прохождения спринтов и курсов в Яндекс Практикуме через Google Chrome на macOS.

---

## 🚀 Быстрый старт

1. Откройте нужный урок или спринт в активной вкладке Google Chrome.
2. Откройте терминал и запустите:
   ```bash
   node ~/Desktop/practicum_speedrunner/speedrun.js
   ```
3. Скрипт сам решит все задачи, вставит правильный код в Monaco Editor и Redux Store, проверит решение, раскроет спойлеры теории, ответит на квизы и перейдет к следующим урокам.
4. По окончании спринта воспроизведётся звуковой сигнал (`Glass.aiff`) и голосовое уведомление (`say`).

---

## 🛠 Архитектурные особенности и маркеры

- **Подключение к Chrome**: Работает через Main World Execution через AppleScript `javascript:` URL injection с детерминированным nonce-мостом. Не требует портов DevTools, CDP или WebSockets.
- **Решение тренажёров**:
  - Исходные авторские решения берутся напрямую из Redux Store: `store.getState().trainerReducer.task.answer_panes`.
  - Модели Monaco обновляются через: `window.monaco.editor.getModels().find(m => m.uri.toString().endsWith(pane.name)).setValue(pane.content)`.
  - Состояние Redux для тестового сервера Feynman синхронизируется вызовом `f.memoizedProps.setPanes(task.answer_panes)` на React Fiber компонента редактора.
- **Кнопки и селекторы**:
  - Кнопка проверки задачи: `.trainer-footer__check-button`
  - Кнопка перехода к следующей задаче/уроку: `.trainer-footer__solution-button` (Далее / Следующий урок)
  - Кнопка перехода к тренажёру из теории: `button, a` с текстом `"Перейти к заданию"` или `"Начать урок"`
  - Закрытие оверлея теории: `.theory-panel__theory-close-button`
  - Раскрытие скрытых блоков теории: `.content-expander:not(.content-expander_expanded) button`
  - Кнопка следующего урока в теории: `.next-lesson-control__button`
- **Квизы**: Варианты выбора не влияют на прогресс курса и не блокируют сертификат. Скрипт автоматически выбирает вариант, отправляет ответ и сразу переходит дальше.
- **Защита от ошибки 403**: Скрипт ожидает смены URL/TaskId после каждого перехода, предотвращая опережающие клики. При возникновении 403 автоматически выполняет `window.history.back()`.
