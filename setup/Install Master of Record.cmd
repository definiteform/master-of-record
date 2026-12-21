@echo off
rem Installs Master of Record into foobar2000. Close foobar2000 first.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0master-of-record\setup\install.ps1" %*
echo.
pause
