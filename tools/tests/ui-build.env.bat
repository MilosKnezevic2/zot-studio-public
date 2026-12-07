rem Shared by the a11-a14 app tests: the window from the fresh build in .tmp-ui (npx vite build --outDir .tmp-ui),
rem and no provider keys of the person at the keyboard.
if exist %~dp0..\..\.tmp-ui\index.html set ZOT_STUDIO_DIST=%~dp0..\..\.tmp-ui
for %%V in (ANTHROPIC_API_KEY OPENAI_API_KEY GEMINI_API_KEY GOOGLE_API_KEY OPENROUTER_API_KEY GITHUB_TOKEN GH_TOKEN) do set %%V=
