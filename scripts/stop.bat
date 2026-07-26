@echo off
setlocal

cd /d "%~dp0.."

powershell.exe ^
  -NoProfile ^
  -ExecutionPolicy Bypass ^
  -File "%~dp0tools\stop-whu.ps1"

set "WHU_EXIT=%ERRORLEVEL%"

if not "%WHU_EXIT%"=="0" (
  echo.
  echo WHU could not be stopped automatically.
  pause
  exit /b %WHU_EXIT%
)

timeout /t 1 /nobreak >nul
exit /b 0
