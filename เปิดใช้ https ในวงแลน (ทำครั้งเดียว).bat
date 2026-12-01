@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem ทำครั้งเดียว: สร้างใบรับรอง https ให้มือถือใช้กล้องสแกน QR และ GPS ได้ (ทำใหม่เมื่อ IP เครื่องนี้เปลี่ยน)
rem และต้องอนุญาตไฟร์วอลล์ (ไฟล์ อนุญาตไฟร์วอลล์ (ทำครั้งเดียว).bat) ให้พอร์ต 3443 ด้วย
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\https-setup.ps1"
pause
