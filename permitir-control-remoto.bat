@echo off
rem Deja que el celular entre al control remoto de Petalwave (puerto 3738)
rem Solo abre ese puerto, solo para Node.js y solo para equipos de tu misma red (wifi de tu casa).
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
set "NODE=C:\Program Files\nodejs\node.exe"
if exist "%~dp0runtime\node.exe" set "NODE=%~dp0runtime\node.exe"
netsh advfirewall firewall delete rule name="Petalwave control remoto" >nul 2>&1
netsh advfirewall firewall add rule name="Petalwave control remoto" dir=in action=allow protocol=TCP localport=3738 program="%NODE%" remoteip=localsubnet profile=any
if errorlevel 1 (
  echo No se pudo agregar la regla del firewall.
) else (
  echo Listo: el celular ya puede entrar al control remoto. Escanea el QR de nuevo.
)
pause
