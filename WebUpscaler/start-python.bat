@echo off
cd /d "%~dp0"
echo Starting WonLab WebUpscaler (Python)...
start "" http://localhost:8000/
python serve.py 8000
pause
