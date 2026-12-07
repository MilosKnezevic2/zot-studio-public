rem The memory-eater page must crash its renderer without pushing this computer into swapping:
rem every renderer of this run gets at most 512 MB of JavaScript heap (Studio's own window needs far less).
set B3_EXTRA=--js-flags=--max-old-space-size=512
rem The 50 MB page alone may take a minute.
set ZOT_STUDIO_TEST_TIMEOUT=480000
