@echo off
chcp 65001 >nul
node "%~dp0TAO_KEY_BAN_QUYEN.cjs" %1
echo.
pause
