@echo off
rem Both b4 unit suites, three times in a row. Logs: out\b4-unit1.r1..3.log, out\b4-unit2.r1..3.log
rem Writes out\b4-unit3x.done at the end. Start it detached (b4-unit3x-start.ps1): it takes about 90 s.
cd /d %~dp0..\..
if exist tools\tests\out\b4-unit3x.done del tools\tests\out\b4-unit3x.done
for %%R in (1 2 3) do (
  node tools\tests\unit\zotcfg.test.mjs > tools\tests\out\b4-unit1.r%%R.log 2>&1
  node tools\tests\unit\zotcfg2.test.mjs > tools\tests\out\b4-unit2.r%%R.log 2>&1
)
echo unit 3x done> tools\tests\out\b4-unit3x.done
