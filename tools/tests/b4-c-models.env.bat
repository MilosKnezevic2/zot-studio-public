rem b4-c-models: 500 models, and every model listing fails while zot-home\fake-models-fail.flag exists.
rem The test deletes the flag right before it presses Retry (a call count was flaky: the app merges overlapping calls).
set FAKE_ZOT_MODELS=500
set FAKE_ZOT_MODELS_FAIL=
if not exist %TEMP%\zot-studio-test\app-b4-c-models\zot-home mkdir %TEMP%\zot-studio-test\app-b4-c-models\zot-home
echo fail> %TEMP%\zot-studio-test\app-b4-c-models\zot-home\fake-models-fail.flag
