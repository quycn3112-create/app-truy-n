@echo off
chcp 65001 >nul
echo ============================================================
echo   DONG GOI FILE EXE - TRO LY TRUYEN THANH AI
echo ============================================================

if not exist ".venv\Scripts\activate.bat" (
    echo [LOI] Chua chay install_windows.bat de cai dat moi truong .venv.
    pause
    exit /b 1
)

call .venv\Scripts\activate.bat
pyinstaller --clean --noconfirm tro_ly_truyen_thanh.spec

if errorlevel 1 (
    echo [LOI] Qua trinh dong goi PyInstaller that bai.
    pause
    exit /b 1
)

if exist "ffmpeg\bin\ffmpeg.exe" (
    mkdir "dist\TroLyTruyenThanhAI\ffmpeg\bin" >nul 2>&1
    copy /Y "ffmpeg\bin\*.exe" "dist\TroLyTruyenThanhAI\ffmpeg\bin\" >nul
    echo Da sao chep FFmpeg vao thu muc dist\TroLyTruyenThanhAI\ffmpeg\bin
)

echo.
echo [HOAN TAT] File chay nam tai: dist\TroLyTruyenThanhAI\TroLyTruyenThanhAI.exe
pause
