@echo off
rem b5: every plain-node b5 test, 3 times in a row. Log: tools\tests\out\b5-final-unit.log (SUMMARY lines per run)
cd /d %~dp0..\..
echo b5 final unit runs %DATE% %TIME% > tools\tests\out\b5-final-unit.log
for %%R in (1 2 3) do (
  for %%T in (b5-state b5-main b5-lock b5-drafts) do (
    echo == run %%R %%T >> tools\tests\out\b5-final-unit.log
    node tools\tests\unit\%%T.test.mjs > tools\tests\out\%%T-run%%R.log 2>&1
    findstr /b /c:SUMMARY /c:FAIL tools\tests\out\%%T-run%%R.log >> tools\tests\out\b5-final-unit.log
  )
  echo == run %%R b5-pkg >> tools\tests\out\b5-final-unit.log
  node tools\tests\b5-pkg.mjs > tools\tests\out\b5-pkg-run%%R.log 2>&1
  findstr /b /c:SUMMARY /c:FAIL tools\tests\out\b5-pkg-run%%R.log >> tools\tests\out\b5-final-unit.log
)
echo DONE %TIME% >> tools\tests\out\b5-final-unit.log
