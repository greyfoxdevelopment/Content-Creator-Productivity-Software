@echo off
title Video Workflow Planner 2.0 Update
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0update.ps1" %*
set RESULT=%ERRORLEVEL%
echo.
pause
exit /b %RESULT%
