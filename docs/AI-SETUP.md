# JLY Worship — AI Setup & Control Guide

Let an AI agent (Claude, agy, Hermes) set up and run JLY Worship over its local REST API or MCP stdio server.

## 1. Enable the Local API & Create a Token

The REST API is **OFF by default** and binds to `127.0.0.1:8790` (localhost only) unless "Allow LAN" is checked.

### Option A: In the App UI
1. Click **API** in the top toolbar (or **Options → Local API & Tokens...**).
2. Check **Enable Local REST API** and click **Save & Restart**.
3. Under **API Tokens**, enter a name (e.g. `agy-agent`), choose scope (`read`, `live`, or `write`), and click **Create Token**.
4. Copy the token (`jlyw_...`) immediately — it is stored **SHA-256 hashed** and shown only once.

### Option B: CLI (no UI clicking)
```bash
npx electron . --create-token --name agy-agent --scope write
```
Prints the raw token once to stdout and exits `0`.

### Scopes
| Scope | Allowed operations |
| --- | --- |
| `read` | All `GET` endpoints (`/state`, `/songs`, `/scripture`, `/schedule`, `/themes`, `/midi/map`, `/openapi.json`) |
| `live` | `read` + `/live/*`, `/alert`, `/timer` |
| `write` | `read` + `live` + songs/themes/schedule/settings/MIDI/bootstrap/connector mutations |

---

## 2. MCP Server Configuration (Claude / agy / Hermes)

Export the token in your environment first:
```bash
export JLYW_TOKEN="jlyw_replace_with_your_token"
```

Add to your MCP client config (e.g. Claude Desktop `claude_desktop_config.json`, or agy/Hermes MCP settings):
```json
{
  "mcpServers": {
    "jly-worship": {
      "command": "node",
      "args": [
        "/absolute/path/to/jly-worship/src/mcp/server.js",
        "--api",
        "http://127.0.0.1:8790",
        "--token-env",
        "JLYW_TOKEN"
      ],
      "env": {
        "JLYW_TOKEN": "jlyw_replace_with_your_token"
      }
    }
  }
}
```

Or run directly:
```bash
JLYW_TOKEN=jlyw_... node src/mcp/server.js --api http://127.0.0.1:8790 --token-env JLYW_TOKEN
```

---

## 3. curl Examples

Set env vars:
```bash
export API="http://127.0.0.1:8790"
export JLYW_TOKEN="jlyw_replace_with_your_token"
```

### Bootstrap (idempotent)
```bash
curl -sS -X POST "$API/setup/bootstrap" \
  -H "Authorization: Bearer $JLYW_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"songsFolder":"/path/to/songs"}'
```

### OpenAPI Spec & State
```bash
curl -sS -H "Authorization: Bearer $JLYW_TOKEN" "$API/openapi.json" | jq '.paths | keys'
curl -sS -H "Authorization: Bearer $JLYW_TOKEN" "$API/state"
```

### Batch Import Songs
```bash
curl -sS -X POST "$API/songs/import" \
  -H "Authorization: Bearer $JLYW_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"text":"Title: Sample Hymn\nAuthor: Public Domain\n\nVerse 1\nLine one\nLine two\n---\nTitle: Chorus\n\nPraise the Lord"}'
```

### Lookup Scripture & Add to Schedule
```bash
curl -sS -H "Authorization: Bearer $JLYW_TOKEN" "$API/scripture?ref=John%203:16&bible=kjv"

curl -sS -X POST "$API/schedule/items" \
  -H "Authorization: Bearer $JLYW_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"type":"scripture","reference":"Juan 3:16","bibleId":"adb1905"}'
```

### Live Controls, Alert & Timer
```bash
curl -sS -X POST -H "Authorization: Bearer $JLYW_TOKEN" "$API/live/goto" \
  -H "Content-Type: application/json" -d '{"itemIndex":0,"slideIndex":0}'
curl -sS -X POST -H "Authorization: Bearer $JLYW_TOKEN" "$API/live/next"
curl -sS -X POST -H "Authorization: Bearer $JLYW_TOKEN" "$API/live/clear"
curl -sS -X POST -H "Authorization: Bearer $JLYW_TOKEN" "$API/live/logo"
curl -sS -X POST -H "Authorization: Bearer $JLYW_TOKEN" "$API/live/black"

curl -sS -X POST -H "Authorization: Bearer $JLYW_TOKEN" "$API/alert" \
  -H "Content-Type: application/json" -d '{"text":"Welcome to JLYCC!"}'

curl -sS -X POST -H "Authorization: Bearer $JLYW_TOKEN" "$API/timer" \
  -H "Content-Type: application/json" -d '{"minutes":5,"label":"Service starts in"}'
```

### MIDI Map
```bash
curl -sS -H "Authorization: Bearer $JLYW_TOKEN" "$API/midi/map"
curl -sS -X PUT -H "Authorization: Bearer $JLYW_TOKEN" "$API/midi/map" \
  -H "Content-Type: application/json" \
  -d '{"channel":0,"mappings":{"prev":{"type":"noteon","number":48,"channel":0},"next":{"type":"noteon","number":50,"channel":0}}}'
```

### app.jlycc.org Connector (Read-Only)
The live `app.jlycc.org` API shape is **not yet wired**. Configure `jlyccBaseUrl` and `jlyccToken` in Options when the schema is available.
```bash
curl -sS -X POST -H "Authorization: Bearer $JLYW_TOKEN" "$API/connectors/jlycc/pull" \
  -H "Content-Type: application/json" -d '{"date":"2026-12-27","bibleId":"kjv"}'
```
