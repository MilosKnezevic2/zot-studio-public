rem B5_DRAFTKILL_DIST=old runs the same kill test against the lead's older dist (before the fix), to prove the test finds the loss.
if [%B5_DRAFTKILL_DIST%]==[old] (set ZOT_STUDIO_DIST=%~dp0..\..\dist) else (set ZOT_STUDIO_DIST=%~dp0..\..\.tmp-b5)
set ZOT_STUDIO_TEST_TIMEOUT=100000
