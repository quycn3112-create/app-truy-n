@echo off
chcp 65001 >nul
echo ============================================================
echo   CAI DAT MOI TRUONG - TRO LY TRUYEN THANH AI (WINDOWS)
echo ============================================================

python --version >nul 2>&1
if errorlevel 1 (
    echo [LOI] Chua cai dat Python 3.10+ hoac chua them vao PATH.
    pause
    exit /b 1
)

if not exist ".venv" (
    echo Dang tao moi truong ao .venv...
    python -m venv .venv
)

call .venv\Scripts\activate.bat
python -m pip install --upgrade pip
pip install -r requirements.txt

echo.
echo [HOAN TAT] Da cai dat thu vien thanh cong!
echo Hay dam bao FFmpeg da duoc cai dat (lenh: winget install Gyan.FFmpeg)
echo Chay phan mem bang lenh: .venv\Scripts\python.exe main.py
pause
