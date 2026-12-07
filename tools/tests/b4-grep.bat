@echo off
rem Report helper: where is something used? Output goes to %TEMP%\zot-studio-test\b4-view\grep.txt
cd /d %~dp0..\..
echo === startRun now
git grep -n "async function startRun" -- electron/services/store.cjs
git grep -n -A46 "async function startRun" -- electron/services/store.cjs
echo === b1fs users
git grep -n -B3 -A12 "b1fs" -- tools/tests/unit/store.test.mjs
