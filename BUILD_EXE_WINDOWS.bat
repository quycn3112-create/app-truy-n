@echo off
chcp 65001 >nul
title Dong goi file EXE - Phan mem Bien tap Tin Truyen thanh Noi bo

echo ====================================================================
echo   DONG GOI PHAN MEM BIEN TAP TIN TRUYEN THANH NOI BO RA FILE .EXE
echo ====================================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo [LOI] May chua cai Node.js. Vui long tai va cai Node.js LTS tai https://nodejs.org
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo [1/3] Dang cai dat thu vien lan dau...
    call npm.cmd install
    if errorlevel 1 (
        echo [LOI] Cai dat thu vien that bai.
        pause
        exit /b 1
    )
)

echo [2/3] Dang bien dich giao dien va bo giong doc Offline...
call npm.cmd run build
if errorlevel 1 (
    echo [LOI] Bien dich Vite that bai.
    pause
    exit /b 1
)

echo [3/3] Dang dong goi ra file .EXE (co san icon Quan hieu)...
call npm.cmd run build:exe:all
if errorlevel 1 (
    echo [LOI] Dong goi file .EXE that bai.
    pause
    exit /b 1
)

echo.
echo ====================================================================
echo   THANH CONG! File .EXE da duoc tao trong thu muc: release\
echo   - release\BienTapTruyenThanh-ChayNgay.exe  (Bam la chay ngay)
echo   - release\BienTapTruyenThanh-CaiDat.exe    (Bo cai dat Windows)
echo ====================================================================
start "" explorer.exe "%~dp0release"
pause
