@echo off
title Foxy Management 2.1.3 Update
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0update.ps1" %*
set RESULT=%ERRORLEVEL%
echo.
pause
exit /b %RESULT%
