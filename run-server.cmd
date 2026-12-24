@echo off
rem Written by install.ps1: starts the Dreamlike Transportation server with its settings.
set HOST=0.0.0.0
set PORT=8765
set OLLAMA_URL=http://localhost:11434
set POEM_MODEL=gemma3:4b
set POET_MODEL=dreamlike-poet
set POEM_TIMEOUT=90
cd /d "C:\Git\Dreamlike_transportation"
"C:\Python311\python.exe" "C:\Git\Dreamlike_transportation\server.py" >> "C:\Git\Dreamlike_transportation\server.log" 2>&1
