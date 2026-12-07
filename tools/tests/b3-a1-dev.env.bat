rem "Another program" that holds two ports for the busy-port checks. Ends with this run (or after 280 s at the latest).
set HOLD_UNTIL_LOG=%~dp0out\b3-a1-dev.log
start "" /b node tools\tests\b3-fix\hold.cjs 280 4850 4851
set HOLD_UNTIL_LOG=
