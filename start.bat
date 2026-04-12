@echo off
setlocal

cd /d "%~dp0"

if not exist "node_modules" (
  echo Installing dependencies...
  npm.cmd install
  if errorlevel 1 goto :end
)

echo Starting tracker...
npm.cmd run dev

:end
endlocal
