@echo off
chcp 65001 >nul
title Radar Carrefour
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

%PY% motor\investigar.py %*
if errorlevel 1 (
    echo.
    echo  La investigacion termino con un error. Copia el texto de arriba.
    pause
    exit /b 1
)

echo.
set "SUBIR="
set /p "SUBIR=  Subir los datos al celular (GitHub)? (S/N): "
if /i not "%SUBIR%"=="S" goto fin

git add docs/data/radar.json
git commit -q -m "Radar: datos del %date% %time:~0,5%"
git push -q
if errorlevel 1 (
    echo.
    echo  No se pudo subir. Revisa la conexion o tu sesion de GitHub.
    pause
    exit /b 1
)
echo.
echo  Listo: en un minuto lo ves en el celular.

:fin
echo.
pause
