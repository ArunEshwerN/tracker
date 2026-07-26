@echo off
setlocal

rem Runs the Vite dev server from the repository root and tees output to logs.
cd /d "%~dp0.."

if not exist "logs" mkdir "logs"

echo.>>"logs\server.log"
echo ==================================================>>"logs\server.log"
echo WHU server starting at %date% %time%>>"logs\server.log"
echo ==================================================>>"logs\server.log"

call npm.cmd run dev >>"logs\server.log" 2>&1

echo WHU server stopped at %date% %time%>>"logs\server.log"

endlocal
