@echo off
cd /d "%~dp0"
echo Starting WonLab WebUpscaler (Node.js / npm)...
start "" http://localhost:4173/
npm start
pause
