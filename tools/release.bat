@echo off
rem Publishes the current version as a GitHub release; every installed Studio updates itself from it.
rem Usage: tools\release.bat [--beta] [--notes "what changed"] [--skip-build] [--dry-run] [--skip-tests (only with --dry-run)]
rem First raise "version" in package.json and commit.
cd /d %~dp0..
node tools\release.mjs %*
