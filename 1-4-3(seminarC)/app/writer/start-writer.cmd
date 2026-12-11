@echo off
rem 1-4-3 작성 서비스(Claude Code·Codex·Antigravity CLI를 부르는 :8095). 윈도우 로그인 때 시작 프로그램이 이 파일을 창 없이 실행한다.
rem 이미 켜져 있으면 다시 켜지 않는다. 기록은 app\writer\writer.log
cd /d "%~dp0..\.."
curl -s -m 2 http://127.0.0.1:8095/health >nul 2>&1 && exit /b 0
"C:\Program Files\nodejs\node.exe" app\writer\writer.js >> app\writer\writer.log 2>&1
