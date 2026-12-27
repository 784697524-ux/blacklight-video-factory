@echo off
setlocal
chcp 65001 >nul
set "YX_PACKAGE_DIR=%~dp0"
powershell.exe -NoLogo -NoProfile -Command "$ErrorActionPreference='Stop'; $root=$env:YX_PACKAGE_DIR; $zip=Join-Path $root 'runtime\python-embed.zip'; $info=Get-Content -LiteralPath (Join-Path $root 'runtime\runtime.json') -Raw | ConvertFrom-Json; if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant() -ne $info.sha256) { throw 'Runtime checksum mismatch' }; $boot=Join-Path $root '.bootstrap'; if (!(Test-Path -LiteralPath (Join-Path $boot 'python.exe'))) { Expand-Archive -LiteralPath $zip -DestinationPath $boot -Force }; & (Join-Path $boot 'python.exe') -I -B (Join-Path $root 'native\bootstrap.py') install; exit $LASTEXITCODE"
set "YX_RESULT=%ERRORLEVEL%"
if "%YX_RESULT%"=="0" (echo Installation completed. Open the included installation guide.) else (echo Installation failed. Keep this window and check the error above.)
if not defined YX_INSTALL_TEST pause
exit /b %YX_RESULT%
