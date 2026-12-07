@echo off
rem One-time: the official starter projects (for the false-positive hunt of the page checker). Background, logs next to them.
rem Usage: starters.bat vite | next | astro
cd /d %TEMP%\zot-studio-test\b3-projects
if [%1]==[vite] if not exist vite-starter start "" /b cmd /c "npm create -y vite@latest vite-starter -- --template react < nul > install-vite-starter.log 2>&1 & cd vite-starter && npm install --no-audit --no-fund --loglevel=error >> ..\install-vite-starter.log 2>&1 & echo INSTALL-DONE >> ..\install-vite-starter.log"
if [%1]==[next] if not exist next-starter start "" /b cmd /c "npx --yes create-next-app@latest next-starter --js --no-eslint --no-tailwind --no-src-dir --app --no-turbopack --no-import-alias --use-npm --disable-git --yes < nul > install-next-starter.log 2>&1 & echo INSTALL-DONE >> install-next-starter.log"
if [%1]==[astro] if not exist astro-starter start "" /b cmd /c "npm create -y astro@latest astro-starter -- --template basics --install --no-git --yes --skip-houston < nul > install-astro-starter.log 2>&1 & echo INSTALL-DONE >> install-astro-starter.log"
