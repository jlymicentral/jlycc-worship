# End-to-End Proof (Real Electron App + curl + MCP Stdio + LAN Bind)

Run date: `2026-12-23` (macOS, Node `v26.14.0`, Electron `45.8.2`).
All temp userData dirs and tokens were created in `/tmp/jlyw-e2e-*` and deleted on exit.

## 1. Create Token & Launch Real App (localhost, ephemeral port)

Commands:
```bash
TMPDIR_E2E=$(mktemp -d /tmp/jlyw-e2e-XXXXXX)
TOKEN=$(npx electron . --user-data-dir "$TMPDIR_E2E" --create-token --name e2e-agent --scope write 2>/dev/null | tail -n 1)
JLYW_API_ENABLED=1 JLYW_API_PORT=0 npx electron . --user-data-dir "$TMPDIR_E2E" >"$LOG_LOCAL" 2>&1 &
```

Real output:
```text
LAN_IP=192.168.18.14
TOKEN_PREFIX=jlyw_e7fd4c9... (len=53)
[api] listening http://127.0.0.1:53440 (allowLan=false)
```

## 2. curl Workflow Against `http://127.0.0.1:53440`

### `POST /setup/bootstrap`
```bash
curl -sS -X POST "$API/setup/bootstrap" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{}'
```
```json
{"ok":true,"changes":["selected-output-display"],"activeThemeId":"classic-dark","outputDisplayId":2,"midiActionsCount":9,"songsImported":0,"songsSkipped":0}
```

### `POST /songs`
```bash
curl -sS -X POST "$API/songs" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"title":"E2E Grace","author":"Test","lyrics":"Verse 1\nLine one\n\nChorus\nLine two"}'
```
```json
{"ok":true,"song":{"id":"song-17a2c68f","title":"E2E Grace","author":"Test","lyrics":"Verse 1\nLine one\n\nChorus\nLine two","updatedAt":"2026-12-23T02:08:50.507Z"}}
```

### `GET /scripture?ref=John%203:16&bible=kjv`
```bash
curl -sS -H "Authorization: Bearer $TOKEN" "$API/scripture?ref=John%203:16&bible=kjv"
```
```json
{"ok":true,"bible":{"id":"kjv","shortName":"KJV","name":"King James Version (1769)"},"reference":"John 3:16","verses":[{"book":"John","chapter":3,"verse":16,"text":"For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.","reference":"John 3:16"}],"slides":[{"label":"John 3:16 (KJV)","text":"For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life."}]}
```

### `PUT /schedule`
```bash
curl -sS -X PUT "$API/schedule" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"title":"E2E Service","items":[{"type":"song","title":"E2E Grace","lyrics":"Verse 1\nLine one\n\nChorus\nLine two"},{"type":"scripture","reference":"John 3:16","bibleId":"kjv"}]}'
```
```json
{"ok":true,"schedule":{"title":"E2E Service","filePath":"","items":[{"id":"item-1","type":"song","refId":"","title":"E2E Grace","subtitle":"","slides":[{"label":"Verse 1","text":"Line one","mediaPath":"","mediaType":""},{"label":"Chorus","text":"Line two","mediaPath":"","mediaType":""}]},{"id":"item-2","type":"scripture","refId":"kjv:John 3:16","title":"John 3:16 (KJV)","subtitle":"King James Version (1769)","slides":[{"label":"John 3:16 (KJV)","text":"For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.","mediaPath":"","mediaType":""}]}]}}
```

### `POST /live/goto` then `POST /live/next`
```bash
curl -sS -X POST "$API/live/goto" -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{"itemIndex":0,"slideIndex":0}'
curl -sS -X POST "$API/live/next" -H "Authorization: Bearer $TOKEN"
```
```text
POST /live/goto -> ok:true, liveItemIndex:0, liveSlideIndex:0, liveSlide.label="Verse 1", liveSlide.text="Line one"
POST /live/next -> ok:true, cmd:"next", liveItemIndex:0, liveSlideIndex:1, liveSlide.label="Chorus", liveSlide.text="Line two"
```

### `GET /state`
```bash
curl -sS -H "Authorization: Bearer $TOKEN" "$API/state"
```
```json
{"ok":true,"state":{"schedule":{"title":"E2E Service","filePath":"","items":[{"id":"item-1","type":"song","refId":"","title":"E2E Grace","subtitle":"","slides":[{"label":"Verse 1","text":"Line one","mediaPath":"","mediaType":"","mediaUrl":""},{"label":"Chorus","text":"Line two","mediaPath":"","mediaType":"","mediaUrl":""}]},{"id":"item-2","type":"scripture","refId":"kjv:John 3:16","title":"John 3:16 (KJV)","subtitle":"King James Version (1769)","slides":[{"label":"John 3:16 (KJV)","text":"For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.","mediaPath":"","mediaType":"","mediaUrl":""}]}]},"previewItemIndex":0,"previewSlideIndex":0,"previewItem":{"id":"item-1","type":"song","refId":"","title":"E2E Grace","subtitle":"","slides":[{"label":"Verse 1","text":"Line one","mediaPath":"","mediaType":"","mediaUrl":""},{"label":"Chorus","text":"Line two","mediaPath":"","mediaType":"","mediaUrl":""}]},"previewSlide":{"label":"Verse 1","text":"Line one","mediaPath":"","mediaType":"","mediaUrl":""},"liveItemIndex":0,"liveSlideIndex":1,"liveItem":{"id":"item-1","type":"song","refId":"","title":"E2E Grace","subtitle":"","slides":[{"label":"Verse 1","text":"Line one","mediaPath":"","mediaType":"","mediaUrl":""},{"label":"Chorus","text":"Line two","mediaPath":"","mediaType":"","mediaUrl":""}]},"liveSlide":{"label":"Chorus","text":"Line two","mediaPath":"","mediaType":"","mediaUrl":""},"black":false,"clear":false,"logo":false,"alertText":"","countdown":{"active":false,"label":"","endTimeMs":0},"activeTheme":{"id":"classic-dark","name":"Classic Dark","bgColor":"#0b1020","bgImage":"","fontFamily":"Segoe UI, Inter, Arial, sans-serif","fontSize":56,"fontColor":"#ffffff","textShadow":true,"align":"center","bgImageUrl":""},"logoUrl":""}}
```

## 3. MCP Server Over Stdio JSON-RPC (3 Tools)

Spawns `node src/mcp/server.js --api http://127.0.0.1:53440 --token-env JLYW_TOKEN` with `JLYW_TOKEN` in env, sends `initialize` and 3 `tools/call` requests:

```text
initialize: {"name":"jly-worship-mcp","version":"1.5.0"}
tool 1 (lookup_scripture) isError=false: { "ok": true, "bible": { "id": "kjv", "shortName": "KJV", "name": "King James Version (1769)" }, "reference": "John 3:16", "verses": [ { "book": "John", "chapter": 3, "verse": 16, "text": "For God so loved the world, tha
tool 2 (live_command prev) isError=false: { "ok": true, "cmd": "prev", "state": { "schedule": { "title": "E2E Service", "filePath": "", "items": [ { "id": "item-1", "type": "song", "refId": "", "title": "E2E Grace", "subtitle": "", "slides": [ { "label": "Verse 
tool 3 (get_state) isError=false: { "ok": true, "state": { "schedule": { "title": "E2E Service", "filePath": "", "items": [ { "id": "item-1", "type": "song", "refId": "", "title": "E2E Grace", "subtitle": "", "slides": [ { "label": "Verse 1", "text": "Li
```

## 4. LAN Bind (`0.0.0.0`, `allowLan=true`) via Mac LAN IP

```bash
JLYW_API_ENABLED=1 JLYW_API_PORT=0 JLYW_API_ALLOW_LAN=1 npx electron . --user-data-dir "$TMPDIR_E2E" >"$LOG_LAN" 2>&1 &
curl -sS -H "Authorization: Bearer $TOKEN" "http://$LAN_IP:$LAN_PORT/state"
```

Real output:
```text
[api] listening http://0.0.0.0:53453 (allowLan=true)
LAN_IP=192.168.18.14 LAN_PORT=53453
{"ok":true,"scheduleTitle":"Sunday Service","items":1,"liveItemIndex":-1,"liveSlideIndex":0}
=== KILLED CLEAN ===
```
Note: `LAN_IP=192.168.18.14` verified on the same Mac over its LAN interface (not from a separate physical machine).


## after gate round 1

Re-ran against live Electron app (`--user-data-dir <tmp> --api-enabled --api-port 18794`) after gate round 1 fixes (2026-12-23):

```text
=== create-token default scope check ===
READ_TOK_PREFIX=jlyw_ len=53
=== create-token explicit write ===
WRITE_TOK_PREFIX=jlyw_ len=53
--- GET /state (no token -> expect 401) ---
401
--- POST /live/black (default read token -> expect 403) ---
403
--- GET /settings (pairingCode masked) ---
{ wsEnabled: false, pairingCode: '***', pairingCodeSet: true }
--- PUT /settings forbidden key apiAllowLan (expect 400) ---
{"ok":false,"error":"Setting \"apiAllowLan\" cannot be changed via REST API."} [400]
--- POST /schedule/save traversal (expect 400) ---
{"ok":false,"error":"Path is outside the allowed directory."} [400]
--- GET /state bad Host header (expect 421) ---
421
--- POST /live/black (write token -> expect 200) ---
{ ok: true, black: true }
--- E2E4 DONE ---
```
