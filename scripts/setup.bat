@echo off
setlocal

cd /d "%~dp0.."

echo.
echo ================================================
echo   Watch History Ultimatum - launcher setup
echo ================================================
echo.

if not exist "node_modules" (
  echo Installing Node dependencies...
  call npm.cmd install

  if errorlevel 1 (
    echo.
    echo Dependency installation failed.
    pause
    exit /b 1
  )
)

powershell.exe ^
  -NoProfile ^
  -ExecutionPolicy Bypass ^
  -File "%~dp0tools\setup-launcher.ps1"

if errorlevel 1 (
  echo.
  echo Launcher setup failed.
  pause
  exit /b 1
)

echo.
echo Setup complete.
echo.
pause

endlocal
