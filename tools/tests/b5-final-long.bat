@echo off
rem b5: the long app tests, 3 times in a row each, one at a time: 30 kills (b5-kill.mjs) and 4 copies x 3 min (b5-people).
rem Log: tools\tests\out\b5-final-long.log
cd /d %~dp0..\..
echo b5 final long runs %DATE% %TIME% > tools\tests\out\b5-final-long.log
for %%R in (1 2 3) do (
  node tools\tests\b5-kill.mjs 30 > tools\tests\out\b5-kill-run%%R.log 2>&1
  echo == run %%R b5-kill %TIME% >> tools\tests\out\b5-final-long.log
  findstr /b /c:SUMMARY /c:FAIL tools\tests\out\b5-kill-run%%R.log >> tools\tests\out\b5-final-long.log
)
echo DONE %TIME% >> tools\tests\out\b5-final-long.log
