@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
title Dong goi file EXE - Phan mem Bien tap Tin Truyen thanh Noi bo

set CSC_IDENTITY_AUTO_DISCOVERY=false
set WIN_CSC_LINK=
set ELECTRON_BUILDER_ALLOW_UNRESOLVED_DEPENDENCIES=true

echo ====================================================================
echo   DONG GOI PHAN MEM BIEN TAP TIN TRUYEN THANH NOI BO RA FILE .EXE
echo   Thu muc lam viec: %CD%
echo ====================================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo [LOI] May chua cai Node.js. Vui long tai va cai Node.js LTS tai https://nodejs.org
    pause
    exit /b 1
)

set NEED_INSTALL=0
if not exist "node_modules\electron\dist\electron.exe" set NEED_INSTALL=1
if not exist "node_modules\electron-builder\package.json" set NEED_INSTALL=1
if not exist "node_modules\vite\package.json" set NEED_INSTALL=1

if "%NEED_INSTALL%"=="1" (
    echo [1/3] Dang cai dat thu vien can thiet...
    if exist "package-lock.json" del /f /q "package-lock.json" >nul 2>nul
    call npm.cmd install --legacy-peer-deps --no-audit --no-fund
    if errorlevel 1 (
        echo.
        echo [LOI] Cai dat thu vien that bai. Hay kiem tra ket noi mang va chay lai.
        pause
        exit /b 1
    )
) else (
    echo [1/3] Thu vien da san sang, bo qua buoc cai dat.
)

echo.
echo [2/3] Dang kiem tra bo giong doc Offline va bien dich giao dien...
call node electron/ensure-tts-assets.cjs
if errorlevel 1 (
    echo.
    echo [LOI] Khong chuan bi duoc tep giong doc Offline. Kiem tra ket noi mang va thu lai.
    pause
    exit /b 1
)
call npm.cmd run build
if errorlevel 1 (
    echo.
    echo [LOI] Bien dich Vite that bai.
    pause
    exit /b 1
)

if not exist "dist\index.html" (
    echo [LOI] Khong tim thay dist\index.html sau khi bien dich.
    pause
    exit /b 1
)

echo.
echo [3/3] Dang dong goi ra file .EXE (co san icon Quan hieu)...
call npm.cmd run pack:exe:all
if errorlevel 1 (
    echo.
    echo [CANH BAO] Khong tao duoc bo cai dat NSIS, dang thu dong goi ban Chay Ngay Portable...
    call npm.cmd run pack:exe
    if errorlevel 1 (
        echo.
        echo [CANH BAO] Dang dong goi sang thu muc chay truc tiep (release\win-unpacked\BienTapTruyenThanh.exe)...
        call npx.cmd electron-builder --win dir --x64
        if errorlevel 1 (
            echo.
            echo [LOI] Dong goi file .EXE that bai. Vui long chup anh man hinh loi nay gui lai.
            pause
            exit /b 1
        )
        echo.
        echo ====================================================================
        echo   THANH CONG! Hay mo file chay truc tiep tai:
        echo   - release\win-unpacked\BienTapTruyenThanh.exe
        echo ====================================================================
        start "" explorer.exe "%~dp0release\win-unpacked"
        pause
        exit /b 0
    )
)

echo.
echo ====================================================================
echo   THANH CONG! File .EXE da duoc tao trong thu muc: release\
echo   - release\BienTapTruyenThanh-ChayNgay.exe  (Bam la chay ngay)
echo   - release\BienTapTruyenThanh-CaiDat.exe    (Bo cai dat Windows)
echo ====================================================================
start "" explorer.exe "%~dp0release"
pause
