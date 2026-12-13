@echo off
title Sonjog local test PBX  -  keep this window open
cd /d "%~dp0"
echo.
echo  Sonjog Call - LOCAL TEST PBX (Asterisk in WSL)
echo  ==============================================
echo.
echo  Starting Ubuntu and Asterisk...
wsl.exe -d Ubuntu-24.04 -u root -- bash -c "systemctl is-active --quiet asterisk || systemctl start asterisk; sleep 2; asterisk -rx 'core show version' | cut -c1-40; asterisk -rx 'pjsip show endpoints' | grep -E 'Endpoint:  10'"
if errorlevel 1 (
  echo.
  echo  [ERROR] Ubuntu or Asterisk did not start. Show this window to Claude.
  pause
  exit /b 1
)
for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "(Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias 'Wi-Fi' -ErrorAction SilentlyContinue).IPAddress"`) do set LANIP=%%i
echo.
echo  Test page on this PC:   http://localhost:8090
echo  Test page on a phone:   http://%LANIP%:8090   (same Wi-Fi; Chrome flag needed, see README)
echo  The page fills in the server address by itself.
echo  Passwords: wsl -d Ubuntu-24.04 -u root -- cat /root/sonjog-test-credentials.txt
echo  (or ask Claude)
echo.
echo  KEEP THIS WINDOW OPEN. Closing it stops the test page,
echo  and Ubuntu/Asterisk shut down by themselves a little later.
echo.
start "" /b python -I -m http.server 8090 --bind 0.0.0.0 --directory "%~dp0webtest" >nul 2>&1
wsl.exe -d Ubuntu-24.04 -u root -- sleep infinity
