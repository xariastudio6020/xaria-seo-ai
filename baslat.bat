@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\windows\baslat.ps1"
if errorlevel 1 pause
