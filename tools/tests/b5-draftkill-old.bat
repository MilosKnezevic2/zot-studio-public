@echo off
rem b5: the draft kill test against the lead's older dist (before the drafts fix). Expected: the draft is LOST.
cd /d %~dp0..\..
set B5_DRAFTKILL_DIST=old
start "" /b cmd /c node tools\tests\b5-draftkill.mjs ^> tools\tests\out\b5-draftkill-old.log 2^>^&1
