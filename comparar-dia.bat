@echo off
chcp 65001 >nul
title Comparador Carrefour / Dia
cd /d "%~dp0"

rem Busca un Python que REALMENTE funcione (ver abrir-verificador.bat).
set "PY="
py -3 -c "pass" >nul 2>&1 && set "PY=py -3"
if not defined PY python -c "pass" >nul 2>&1 && set "PY=python"
if not defined PY python3 -c "pass" >nul 2>&1 && set "PY=python3"
if not defined PY (
    echo.
    echo  No encontre Python. Instalalo desde https://www.python.org/downloads/
    echo  ^(tilda "Add python.exe to PATH"^) y volve a hacer doble clic.
    echo.
    pause
    exit /b 1
)

%PY% comparador\servidor.py %*
if errorlevel 1 (
    echo.
    echo  El programa termino con un error. Copia el texto de arriba.
    pause
)
