@echo off
setlocal

cd /d "%~dp0"

if not exist "node_modules" (
  echo Installing dependencies...
  call npm.cmd install
  if errorlevel 1 goto :end
)

echo Starting tracker on http://127.0.0.1:4173
start "Tracker Dev Server" cmd /k "cd /d ""%~dp0"" && npm.cmd run dev"
timeout /t 3 /nobreak >nul
start "" "http://127.0.0.1:4173"

:end
endlocal
