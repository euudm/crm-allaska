@echo off
rem Mantem o CRM (porta 5010) sempre no ar.
rem Roda escondido pela tarefa "Allaska CRM" do Agendador de Tarefas (ao entrar no Windows).
rem Se o CRM ja estiver no ar, so espera. Se cair, liga de novo.
cd /d "%~dp0"
:loop
netstat -ano | findstr /r /c:":5010 .*LISTENING" >nul
if %errorlevel%==0 (
  timeout /t 30 /nobreak >nul
  goto loop
)
echo [%date% %time%] guarda: CRM fora do ar, ligando >> crm-server.log
node server.js >> crm-server.log 2>&1
echo [%date% %time%] guarda: CRM parou (codigo %errorlevel%) >> crm-server.log
timeout /t 5 /nobreak >nul
goto loop
