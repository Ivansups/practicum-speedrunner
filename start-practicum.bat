@echo off
chcp 65001 >nul
setlocal EnableExtensions
title Practicum Speedrunner
cd /d "%~dp0"

set "PORT=9222"

echo ============================================================
echo   Yandex Practicum Speedrunner - Windows
echo ============================================================
echo.

netstat -ano | findstr ":%PORT% " >nul
if not errorlevel 1 goto :run_bot

echo [i] Port %PORT% is closed. Looking for a browser...

set "BROWSER="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" set "BROWSER=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%LocalAppData%\Yandex\YandexBrowser\Application\browser.exe" set "BROWSER=%LocalAppData%\Yandex\YandexBrowser\Application\browser.exe"

if not defined BROWSER (
  echo [!] Chrome was not found in the usual places.
  echo     Start it manually and run this file again:
  echo         chrome.exe --remote-debugging-port=%PORT% https://practicum.yandex.ru/
  echo.
  pause
  exit /b 1
)

echo [i] Starting browser with the DevTools port:
echo     "%BROWSER%" --remote-debugging-port=%PORT%
start "" "%BROWSER%" --remote-debugging-port=%PORT% https://practicum.yandex.ru/
timeout /t 5 >nul

netstat -ano | findstr ":%PORT% " >nul
if errorlevel 1 (
  echo.
  echo [!] Port %PORT% did not open.
  echo     The flag is ignored on an already running browser:
  echo     close EVERY Chrome window and run this file again.
  echo.
  pause
  exit /b 1
)

:run_bot
where node >nul 2>nul
if errorlevel 1 (
  echo [!] Node.js 20+ was not found in PATH. Install it from https://nodejs.org/
  pause
  exit /b 1
)

echo.
echo [i] Running: node speedrun.js
echo.
node speedrun.js

echo.
echo ============================================================
echo   Finished
echo ============================================================
pause
