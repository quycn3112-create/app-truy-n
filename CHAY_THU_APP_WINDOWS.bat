@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
title Chay thu Phan mem Bien tap Tin Truyen thanh Noi bo (Desktop)

set NEED_INSTALL=0
if not exist "node_modules\electron\dist\electron.exe" set NEED_INSTALL=1
if not exist "node_modules\vite\package.json" set NEED_INSTALL=1

if "%NEED_INSTALL%"=="1" (
    echo Dang cai dat thu vien lan dau...
    if exist "package-lock.json" del /f /q "package-lock.json" >nul 2>nul
    call npm.cmd install --legacy-peer-deps --no-audit --no-fund
    if errorlevel 1 (
        echo [LOI] Cai dat thu vien that bai.
        pause
        exit /b 1
    )
)

echo Dang bien dich ung dung...
call npm.cmd run build
if errorlevel 1 (
    echo [LOI] Bien dich that bai.
    pause
    exit /b 1
)

echo Dang mo cua so phan mem Desktop...
call npm.cmd run electron:dev
pause
