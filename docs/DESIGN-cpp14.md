# DESIGN cpp14 (stage message, Black, reopen/detect, apply checkbox)

Reuse map:
- Output-window sync: `publishFailSafe` (components/output/failSafe.ts:44, utils/listeners.ts:411,530, utils/receivers.ts:270)
- Black layer: FailSafe.svelte + `failSafeCovers` (audience only, content underneath untouched), Output.svelte:487
- Messages: components/chat/chat.ts (`sendOutgoingChatMessage`, `clearQuickMessage`), stage box stage/Stagebox.svelte:516
- Reopen: `restartOutputs` (utils/updateSettings.ts:231), `toggleOutputs` (helpers/output.ts); displays: Main.GET_DISPLAYS in Screens.svelte

Single source of truth:
- `stageMessage` (chat.ts): the operator message on the stage screen, or null. Chat history is not touched by clearing.
- `blackoutActive` (failSafe.ts): Black on/off, on the EXISTING toolbar Black button (was Clear All + restore, main/Top.svelte). Autopilot treats it like fail-safe (blocked).

Modules: no new module. New logic: publish helpers beside `publishFailSafe`, `clearStageMessage`, `reopenOutputs` (outputs/reopen.ts, pure choice of ids).
Item 4: REMOVE the checkbox. A service item and the library song are one object (showsCache); editors write it directly and autosave.
A safe "off" needs a per-service copy of the song plus undo/cloud-sync handling: a feature, not a fix.

Not built: stage-device (incoming) replies on the physical screen, stage message auto-clear for typed text, API/MCP for Black,
per-screen Black, reopening capture-only outputs (NDI-only/stream-only), per-service song copies.
