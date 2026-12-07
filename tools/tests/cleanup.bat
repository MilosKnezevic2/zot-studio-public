@echo off
rem Lead: removes the per-tester build folders (only these names, only inside the repo) and stops keep-awake.
cd /d %~dp0..\..
for %%d in (.tmp-b1 .tmp-b2 .tmp-b3 .tmp-b4 .tmp-b5 .tmp-final .tmp-lead) do if exist %%d rmdir /s /q %%d
if exist tools\keepawake.on del tools\keepawake.on
dir /b /ad .tmp-* 2>nul
echo cleanup done
