@echo off
title Alisketra Studio (dev)
cd /d "%~dp0"

where pnpm >nul 2>nul
if errorlevel 1 (
    echo pnpm not found. Run: npm install -g pnpm
    pause
    exit /b 1
)

rem The app builds against the shared code in the sibling dawn-core folder (Rust crate and TypeScript packages).
if not exist "..\dawn-core\crates\dawn-core\Cargo.toml" (
    echo dawn-core not found. It must be next to this folder, as ..\dawn-core
    echo Clone it from https://github.com/Second-Dawn-Lab/dawn-core and start this again.
    pause
    exit /b 1
)

rem One dev build at a time: two of them fight over target\debug\alisketra_studio.pdb ("LNK1201 error writing to program
rem database") and over port 1420.
rem The full path of find: Git ships another "find" that may come first on PATH, and then this check never fires.
tasklist /fi "imagename eq alisketra-studio.exe" 2>nul | "%SystemRoot%\System32\find.exe" /i "alisketra-studio.exe" >nul
if not errorlevel 1 (
    echo Alisketra Studio is already running. Close it first, then start this again.
    pause
    exit /b 1
)
netstat -ano | findstr /r /c:":1420 .*LISTENING" >nul
if not errorlevel 1 (
    echo Port 1420 is in use: another dev build or a stray node process is running. Close it first.
    pause
    exit /b 1
)

rem pnpm is a batch file itself: without "call" this script would end when pnpm does.
if not exist "node_modules\" (
    echo Installing packages first...
    call pnpm install
    if errorlevel 1 (
        echo pnpm install failed. Fix the problem shown above, then start this again.
        pause
        exit /b 1
    )
)

rem No incremental compilation: stale incremental data crashed rustc on the Owl-L project before.
set CARGO_INCREMENTAL=0
rem Dependencies are built optimized in dev and need a lot of memory. When the system runs low on memory
rem (commit limit), rustc dies with 0xc0000409 and cargo reports "can't find crate for tauri_utils". Two jobs at a time
rem keep it safe; raise it with CARGO_BUILD_JOBS if you have memory to spare.
if not defined CARGO_BUILD_JOBS set CARGO_BUILD_JOBS=2

echo Starting Alisketra Studio in dev mode...
call pnpm tauri dev

echo.
echo Alisketra Studio stopped.
pause
