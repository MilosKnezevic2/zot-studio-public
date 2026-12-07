@echo off
rem b5: the draft kill test 3 times in a row. Log: tools\tests\out\b5-draftkill3.log
cd /d %~dp0..\..
echo b5 draftkill x3 %TIME% > tools\tests\out\b5-draftkill3.log
for %%R in (1 2 3) do (
  node tools\tests\b5-draftkill.mjs > tools\tests\out\b5-draftkill-run%%R.log 2>&1
  echo == run %%R >> tools\tests\out\b5-draftkill3.log
  findstr /c:SUMMARY /c:FAIL /c:killed tools\tests\out\b5-draftkill-run%%R.log >> tools\tests\out\b5-draftkill3.log
)
echo DONE %TIME% >> tools\tests\out\b5-draftkill3.log
