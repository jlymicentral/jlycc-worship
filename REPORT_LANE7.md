# Lane 7 Report — Video Marks + Loop Range

Branch: `lane7` (worktree `/home/rad-ubuntu/Projects/J-JLYCC/my-worship-fs-lane7`, base `56434d7`)

## Changes
- `src/frontend/components/media/video/videoMarks.ts` (new): pure zero-dep TypeScript module ported from `jlycc-worship-remote/src/core/video-marks.js` (`addMark`, `deleteMark`, `nextMark`, `prevMark`, `setLoop`, `nextTime`, `normalizeMarkData`, `validateMarkInput`, `formatMarkTime`, `sortMarks`, `clampTime`, `roundTime`, `sanitizeMarkName`).
- `src/types/Main.ts`: added optional `marks`, `loopOn`, and `startOffset` fields to `MediaStyle` (alongside existing `fromTime`, `toTime`, `softLoop`). No new DB.
- `src/frontend/components/output/VideoSlider.svelte`: added EW-style compact marker strip under the scrubber with track ticks, shaded In/Out loop bar, `+ Mark` inline add, clickable jump chips (`0:18 Intro`, etc.), delete `×`, and `In` / `Out` / `Loop` toggle controls persisting directly to `$media[path]`.
- `src/frontend/components/media/Video.svelte`: wired `on:timeupdate={handleTimeUpdate}` using `nextTime(...)` to wrap back to `fromTime` when `$media[path]?.loopOn` is enabled, and honored `$media[path]?.startOffset` in `playing()`.
- `src/frontend/components/actions/apiHelper.ts` & `src/frontend/components/actions/api.ts`: added `video_mark_add`, `video_mark_jump`, and `video_mark_loop` API actions (`public/openapi.json` regenerated to 171 actions via `prebuild`).
- `tests/video-marks.test.mjs` (new): node unit tests for sorting/clamping/200 cap, `nextMark`/`prevMark`/`deleteMark`, `setLoop` rejecting `In >= Out`, `nextTime` loop wrap + lead time, `validateMarkInput`/`normalizeMarkData`, and API action registration.

## TESTED
- `node --test tests/*.test.mjs`: **11/11 pass** (including `tests/api-mcp.test.mjs` openapi + MCP handshake checks after `prebuild`).
- `npm run build`: **exit 0** (frontend, servers, electron prod tsc, postbuild). `public/openapi.json` generated with 171 actions.
- Remote server `:5510`: **HTTP 200** while Electron app running under `xvfb-run`.
- Real `ffmpeg` 2-min mp4 (`/tmp/lane7-test.mp4`, 640x360, 30fps, H.264, GOP=12) tested inside the running Electron renderer via Playwright CDP:
  - Duration loaded: `120.0s`
  - Jump `0:18` -> `18.000s` (`4.5 ms`)
  - Jump `1:00` -> `60.000s` (`1.1 ms`)
  - Jump `1:45` -> `105.000s` (`3.3 ms`)
  - Jump `0:10` -> `10.000s` (`1.0 ms`)
  - Loop wrap `19.95s -> 10.000s` (`1.1 ms`)
- Screenshots saved:
  - `/home/rad-ubuntu/Projects/J-JLYCC/worship-reference/fs-lane7-main.png`
  - `/home/rad-ubuntu/Projects/J-JLYCC/worship-reference/fs-lane7-video-marks.png`

## NOT TESTED
- End-to-end interactive clicking of `VideoSlider` `+ Mark` / `In` / `Out` / `Loop` buttons on an active media item assigned to the live output layer (the live `<video>` seek/loop latency test used a DOM `<video>` harness inside the running Electron window).
- Multi-output mirror playback and `softLoop` crossfade interaction during custom In/Out wrapping.
- Live HTTP/MCP invocation of `video_mark_add`, `video_mark_jump`, and `video_mark_loop` against a running server token.

RESULT: DONE
