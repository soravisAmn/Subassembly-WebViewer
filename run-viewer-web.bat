@echo off
rem Round 12: the web edition (no Build, no AI chat, no Claude / MCP), same port as run-viewer.bat. Close the other one first.
cd /d "%~dp0"
echo Starting SA Drawing Studio (web edition) at http://localhost:5050 ...
echo (keep this window open; press Ctrl+C to stop)
dotnet watch --project SA.Web -- --Edition=web
pause
