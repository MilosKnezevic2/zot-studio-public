rem b4-h-guard: local-folder remotes only (git:setRemote/push to %TEMP%\zot-studio-test\work-b4-h-guard-remote.git).
rem A fixed test identity, so commits never depend on the person's own Git configuration.
set ZOT_STUDIO_ALLOW_LOCAL_GIT=1
set GIT_AUTHOR_NAME=b4 test
set GIT_AUTHOR_EMAIL=b4@test.invalid
set GIT_COMMITTER_NAME=b4 test
set GIT_COMMITTER_EMAIL=b4@test.invalid
set GIT_CONFIG_NOSYSTEM=1
set GIT_CONFIG_GLOBAL=%TEMP%\zot-studio-test\b4-no-gitconfig
set ZOT_STUDIO_TEST_TIMEOUT=240000
