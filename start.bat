@echo off
chcp 65001 >nul
title Vazhechi
where node >nul 2>nul || (echo Node.js is not installed. Install the LTS version from https://nodejs.org then run this file again. & pause & exit /b 1)
set ADMIN_PASSWORD=admin1234
set PORT=3000
start "" cmd /c "timeout /t 2 >nul & start chrome http://localhost:3000 || start http://localhost:3000"
node --no-warnings server\index.js
pause
