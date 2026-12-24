@echo off
rem Installs 0prompt on Windows. Usage: install.bat [--prefix DIR]
rem Uses a 0prompt-*.tgz in this folder when present, then this folder, then the npm registry.
setlocal EnableDelayedExpansion
set "DIR=%~dp0"
set "PREFIX="

:args
if "%~1"=="" goto argsdone
if /I "%~1"=="--prefix" goto setprefix
echo Unknown option: %~1
exit /b 2
:setprefix
set "PREFIX=%~2"
shift
shift
goto args
:argsdone

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22.13 or newer is required. Get it from https://nodejs.org
  exit /b 1
)
for /f "tokens=1,2 delims=." %%a in ('node -p "process.versions.node"') do (
  set "MAJOR=%%a"
  set "MINOR=%%b"
)
if !MAJOR! LSS 22 goto badnode
if !MAJOR! EQU 22 if !MINOR! LSS 13 goto badnode
goto versionok
:badnode
echo Node.js 22.13 or newer is required. Found:
node -v
exit /b 1
:versionok

where npm >nul 2>nul
if errorlevel 1 (
  echo npm was not found. Install Node.js from https://nodejs.org ^(it includes npm^).
  exit /b 1
)

set "PKG="
for %%f in ("%DIR%0prompt-*.tgz") do set "PKG=%%~ff"
if not defined PKG if exist "%DIR%package.json" set "PKG=%DIR%"
if not defined PKG set "PKG=0prompt"

echo Installing 0prompt from: !PKG!
if defined PREFIX (
  call npm install -g --prefix "%PREFIX%" "!PKG!"
) else (
  call npm install -g "!PKG!"
)
if errorlevel 1 (
  echo npm install failed.
  exit /b 1
)

rem Environment: data folder (overridable with ZEROPROMPT_HOME).
if not defined ZEROPROMPT_HOME set "ZEROPROMPT_HOME=%USERPROFILE%\.0prompt"
if not exist "%ZEROPROMPT_HOME%" mkdir "%ZEROPROMPT_HOME%"
echo Data folder: %ZEROPROMPT_HOME%

echo.
echo Checking the install:
where 0prompt >nul 2>nul
if errorlevel 1 (
  echo 0prompt is not on your PATH yet. Open a NEW terminal after this script, then run: 0prompt doctor
) else (
  call 0prompt doctor
)
echo.
echo Done. Next steps:
echo   0prompt target add staging --url ^<URL^> --model ^<MODEL^> --authorized "who allowed this test"
echo   0prompt plan staging        rem preview, nothing is sent
echo   0prompt benchmark staging   rem run the fixed test set
echo.
echo Optional environment variables:
echo   ZEROPROMPT_HOME       data folder ^(default %%USERPROFILE%%\.0prompt^)
echo   ZEROPROMPT_MAX_TESTS  default test limit
echo   ZEROPROMPT_STORAGE    local or a database profile name
echo API keys: run "0prompt secret set MY_KEY" or set MY_KEY=...
endlocal
