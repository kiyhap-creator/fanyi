@echo off
setlocal
cd /d "%~dp0"

if not exist "node_modules\electron\dist\electron.exe" (
  echo Installing dependencies, please wait...
  call npm.cmd install
  if errorlevel 1 (
    echo.
    echo Dependency installation failed. If Electron download failed, run:
    echo set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
    echo npm.cmd install
    echo.
    pause
    exit /b 1
  )
)

call npm.cmd start

if errorlevel 1 (
  echo.
  echo Startup failed. Please check the error message above.
  pause
)
