@echo off
rem b5: runs b1's own step files (b1-runs, b1-chats) on the b5 build under b5 run names (b1's files are not touched), to
rem check that b1's KNOWN-BUG lines are now PASS and nothing else in them broke. Logs: tools\tests\out\b5-b1runs.log, b5-b1chats.log
cd /d %~dp0..\..
call tools\tests\b1-bg.bat b5-b1runs - b5-b1runs - b1-runs
call tools\tests\b1-bg.bat b5-b1chats - b5-b1chats - b1-chats
