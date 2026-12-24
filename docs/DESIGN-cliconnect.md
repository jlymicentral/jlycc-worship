# Connect Claude Code (0.7.1)

Flow: main window start -> `shouldAskAiCli` (found, not answered, no output open, no popup) -> "Claude Code found. Connect?".
Connect: API on with a key, localhost (an API already on is left as is) -> `claude mcp add --scope user my-worship`.
No Node needed: the registered command is the app exe with `ELECTRON_RUN_AS_NODE=1` + `resources/mcp`.
AppImage: exe = `$APPIMAGE`, script copied to userData (the mount path changes each start).
Answer: `userData/ai-cli.json` (per PC, not synced). Disconnect (Settings > Connection) removes it and turns the API off if Connect turned it on.
Key: never logged; CLI errors are dropped because they repeat the command line.
Code: `aiCliLogic.ts` (gate), `utils/aiCli.ts` (electron: detect, CLI), `frontend/utils/aiCli.ts` (prompt, API).
Only Claude Code: Codex/Gemini use other syntax, not built.
