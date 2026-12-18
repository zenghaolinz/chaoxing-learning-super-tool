@echo off
chcp 65001 >nul
cd /d "%~dp0\.."
echo 启动 RAG 本地调试台：http://127.0.0.1:18087/
node debug/serve_playground.mjs 18087
