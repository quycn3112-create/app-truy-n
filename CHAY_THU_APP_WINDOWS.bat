@echo off
chcp 65001 >nul
title Chay thu phan mem - Bien tap Tin Truyen thanh Noi bo

if not exist "node_modules" (
    echo Dang cai dat thu vien lan dau...
    call npm.cmd install
)

if not exist "dist\index.html" (
    echo Dang bien dich ung dung...
    call npm.cmd run build
)

echo Dang mo cua so phan mem...
call npm.cmd run electron:dev
