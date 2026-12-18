@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "HF_HOME=%~dp0.cache"
set "UV_CACHE_DIR=%~dp0.uv-cache"
if not defined EMBED_HOST set "EMBED_HOST=127.0.0.1"
if not defined EMBED_PORT set "EMBED_PORT=18086"
if not defined EMBED_MODEL set "EMBED_MODEL=Qwen/Qwen3-Embedding-0.6B"
if not defined EMBED_DEVICE set "EMBED_DEVICE=cpu"

where uv >nul 2>nul
if errorlevel 1 (
    echo [ERROR] 未找到 uv，请先安装 uv 或用 Python 虚拟环境运行 server.py
    pause
    exit /b 1
)

if not exist ".venv\Scripts\python.exe" (
    echo [1/2] 首次运行：正在创建虚拟环境并安装 CPU 版 PyTorch + sentence-transformers...
    uv venv .venv --python 3.12 || exit /b 1
    uv pip install --python .venv\Scripts\python.exe torch --index-url https://download.pytorch.org/whl/cpu || exit /b 1
    uv pip install --python .venv\Scripts\python.exe "sentence-transformers>=4.1.0" "transformers>=4.51.0" "numpy>=1.26.0" || exit /b 1
)

echo [2/2] 启动本地 Embedding 服务：%EMBED_MODEL% (%EMBED_DEVICE%) -^> http://%EMBED_HOST%:%EMBED_PORT%/v1/embeddings
".venv\Scripts\python.exe" server.py
