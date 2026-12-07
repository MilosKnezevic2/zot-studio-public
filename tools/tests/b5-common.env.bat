rem b5: shared settings for every b5 app run (called from tools\tests\b5-*.env.bat)
if exist %~dp0..\..\.tmp-b5\index.html set ZOT_STUDIO_DIST=%~dp0..\..\.tmp-b5
rem Provider keys of the person at the keyboard must never reach a test profile.
for %%V in (ANTHROPIC_API_KEY OPENAI_API_KEY GEMINI_API_KEY GOOGLE_API_KEY OPENROUTER_API_KEY DEEPSEEK_API_KEY XAI_API_KEY MISTRAL_API_KEY GROQ_API_KEY GITHUB_TOKEN GH_TOKEN) do set %%V=
