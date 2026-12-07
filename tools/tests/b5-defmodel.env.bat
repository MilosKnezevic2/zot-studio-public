call %~dp0b5-common.env.bat
if exist %~dp0..\..\.tmp-b5\index.html set ZOT_STUDIO_DIST=%~dp0..\..\.tmp-b5
set FAKE_ZOT_MODELS=500
set FAKE_ZOT_MODELS_FAIL=
set FAKE_ZOT_MODELS_CONFIG=1
set ZOT_STUDIO_TEST_TIMEOUT=120000
