@echo off
rem Albion Flip - « Nos prix » : serveur local + Albion Data Client qui envoie au serveur public ET au serveur local.
rem (Npcap installé sans restriction : le client n'a plus besoin d'être administrateur.)
cd /d "%~dp0"
start "Nos prix" "C:\Users\HENRIQUE\AppData\Local\Programs\Python\Python312\pythonw.exe" nos_prix.py
taskkill /IM albiondata-client.exe /F >nul 2>&1
start "" /D "%~dp0.." "C:\Program Files\Albion Data Client\albiondata-client.exe" -i "https+pow://albion-online-data.com,http://127.0.0.1:8099" -p "http://127.0.0.1:8099" -minimize
