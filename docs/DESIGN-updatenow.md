# Update Now prompt (0.7.1)

Reuse: `src/electron/updater.ts` (electron-updater), `updateLogic.ts` (gating), `popups/Alert.svelte` (dark prompt, Update Now / Later), toolbar Alerts badge (`main/Top.svelte`), `utils/close.ts` (normal quit).
Single source of truth: `updatePromptDecision` = dialog / badge / nothing. Output window open = live.
Live: badge only. The OS notification is removed; the update banner hides.
Update Now: download if needed -> same close as the window X (save, or ask) -> `exitApp` ends with `quitAndInstall`.
Later, closing the prompt, or going live takes back a pending Update Now.
No update or offline: nothing.
Feed: `jlymicentral/jlycc-worship` (= origin, = release.yml). Drafts are invisible to the updater.
Not built: new popup, "ask again later today", changes to Mac/deb (link only).
