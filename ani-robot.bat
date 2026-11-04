@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

where npm >nul 2>nul
if errorlevel 1 (
    echo 未找到 npm。请先安装 Node.js LTS，然后重新运行此文件。
    pause
    exit /b 1
)

if not exist "node_modules\vite\bin\vite.js" (
    echo 正在安装项目依赖...
    call npm install
    if errorlevel 1 (
        echo 依赖安装失败，请检查网络或 npm 配置后重试。
        pause
        exit /b 1
    )
)

start "" /b powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "$url='http://127.0.0.1:8888/'; for ($i=0; $i -lt 60; $i++) { try { $r=Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 1; if ($r.StatusCode -eq 200) { Start-Process $url; exit 0 } } catch {}; Start-Sleep -Seconds 1 }; Start-Process $url"
call npm run dev -- --host 127.0.0.1 --port 8888 --strictPort
pause
