#!/bin/bash
# Starts Google Chrome with flags that stop it from throttling a window that is
# not in focus, so speedrunner keeps its pace while you work in other apps.
#
# Chrome has to be restarted for the flags to apply: the tabs of the last
# session come back with "Continue where you left off" enabled.
set -uo pipefail

CHROME_APP="Google Chrome"
CHROME_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
URL="${1:-https://practicum.yandex.ru/}"

FLAGS=(
  --disable-background-timer-throttling
  --disable-renderer-backgrounding
  --disable-backgrounding-occluded-windows
)

flags_active() {
  # `grep -q` closes the pipe early, and with pipefail that turns into a
  # non-zero status; count matches instead so the whole ps output is consumed.
  local matches
  matches=$(ps -Ao command= | grep -c -- "Contents/MacOS/Google Chrome.*--disable-background-timer-throttling")
  [ "${matches:-0}" -gt 0 ]
}

chrome_running() {
  pgrep -f "Contents/MacOS/Google Chrome" >/dev/null 2>&1
}

if [ ! -x "$CHROME_BIN" ]; then
  echo "Не найден $CHROME_BIN — Chrome установлен в нестандартное место?" >&2
  exit 1
fi

if flags_active; then
  echo "Chrome уже запущен с анти-троттлингом, перезапуск не нужен."
  open -a "$CHROME_APP" "$URL"
  exit 0
fi

if chrome_running; then
  echo "Chrome будет перезапущен, чтобы применить флаги."
  echo "Вкладки вернутся, если в настройках включено «Продолжить с того же места»."
  osascript -e 'tell application "Google Chrome" to quit' >/dev/null 2>&1
  for _ in $(seq 1 30); do
    chrome_running || break
    sleep 0.5
  done
  if chrome_running; then
    echo "Chrome не закрылся за 15 с — закройте его вручную и запустите скрипт снова." >&2
    exit 1
  fi
fi

open -na "$CHROME_APP" --args "${FLAGS[@]}" "$URL"

for _ in $(seq 1 20); do
  flags_active && break
  sleep 0.5
done

if flags_active; then
  echo "Готово: Chrome запущен с анти-троттлингом, вкладка Практикума открыта."
  echo "Теперь прогон не замедляется, когда окно не в фокусе."
else
  echo "Флаги не применились — проверьте вручную:" >&2
  echo "  ps -Ao command= | grep -- --disable-background-timer-throttling" >&2
  exit 1
fi
