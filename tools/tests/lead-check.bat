@echo off
rem Lead: does the tree in its current state still compile? Builds into a throwaway folder, never into dist.
cd /d %~dp0..\..
for %%F in (electron\main.cjs electron\preload.cjs electron\zot.cjs electron\services\store.cjs electron\services\git.cjs electron\services\github.cjs electron\services\devserver.cjs electron\services\sitecheck.cjs electron\services\seo.cjs electron\services\zotcfg.cjs tools\tests\fake-zot.cjs) do (
  node --check %%F
  if errorlevel 1 echo SYNTAX ERROR in %%F
)
call npx vite build --outDir .tmp-lead > tools\tests\out\lead-build.log 2>&1
echo build exit=%errorlevel%
findstr /c:"rror" /c:"built in" tools\tests\out\lead-build.log
