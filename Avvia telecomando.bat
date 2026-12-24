@echo off
cd /d "%~dp0"
python telecomando.py --avvia
if errorlevel 1 pause
