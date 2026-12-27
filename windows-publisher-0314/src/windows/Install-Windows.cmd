@echo off
setlocal
chcp 65001 >nul
set "YX_PACKAGE_DIR=%~dp0"
powershell.exe -NoLogo -NoProfile -Command "$ErrorActionPreference='Stop'; $root=$env:YX_PACKAGE_DIR; $zip=Join-Path $root 'runtime\python-embed.zip'; $info=Get-Content -LiteralPath (Join-Path $root 'runtime\runtime.json') -Raw | ConvertFrom-Json; $sha=[Security.Cryptography.SHA256]::Create(); $actual=([BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($zip)))).Replace('-','').ToLowerInvariant(); if ($actual -ne $info.sha256) { throw 'Runtime checksum mismatch' }; Add-Type -AssemblyName System.IO.Compression.FileSystem; $boot=Join-Path ([IO.Path]::GetTempPath()) ('YingxuSetup-'+[Guid]::NewGuid().ToString('N')); try { [IO.Compression.ZipFile]::ExtractToDirectory($zip,$boot); & (Join-Path $boot 'python.exe') -I -B (Join-Path $root 'native\bootstrap.py') install; $code=$LASTEXITCODE } finally { if ([IO.Directory]::Exists($boot)) { [IO.Directory]::Delete($boot,$true) } }; exit $code"
set "YX_RESULT=%ERRORLEVEL%"
if "%YX_RESULT%"=="0" (echo Installation completed. Open the included installation guide.) else (echo Installation failed. Keep this window and check the error above.)
if not defined YX_INSTALL_TEST pause
exit /b %YX_RESULT%
