@echo off
rem Albion Flip (version PC) : serveur « Nos prix » + Albion Data Client (serveur public ET local) + fenêtre de l'app.
cd /d "%~dp0"
start "" "C:\Users\HENRIQUE\AppData\Local\Programs\Python\Python312\pythonw.exe" nos_prix.py
tasklist /FI "IMAGENAME eq albiondata-client.exe" | find /I "albiondata-client.exe" >nul || start "" /D "%~dp0.." /MIN "C:\Program Files\Albion Data Client\albiondata-client.exe" -i "https+pow://albion-online-data.com,http://127.0.0.1:8099" -p "http://127.0.0.1:8099" -minimize
timeout /t 2 /nobreak >nul
start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" --app=https://luckyhamb.github.io/albion-flip/?pc=1 --window-size=980,900
