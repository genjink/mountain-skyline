@echo off
setlocal
chcp 65001 > nul
pushd "%~dp0"

where node > nul 2>&1
if %errorlevel%==0 (
  echo Starting local server with Node.js...
  start "" http://127.0.0.1:8765
  node server.js
) else (
  echo Node.js not found. Starting local server with Windows PowerShell...
  powershell -NoProfile -ExecutionPolicy Bypass -File ".\server.ps1"
)

if %errorlevel% neq 0 (
  echo.
  echo Failed to start local server.
  pause
)

popd
endlocal
