# My Worship — AI Setup & Control Guide

Let any AI agent (Claude Code, agy/Gemini CLI, Codex CLI, OpenCode, Hermes, or any HTTP client) set up and run My Worship over its local REST API or MCP stdio server.

## 1. Enable the Local API & Create a Token

The REST API is **OFF by default** and binds to `127.0.0.1:8790` (localhost only) unless **Allow LAN** is enabled.

### Option A: In the App UI
1. Click **API** in the top toolbar (or **Options → Local API & Tokens...**).
2. Check **Enable Local REST API**.
3. If an agent runs on another machine (LAN or Tailscale), also check **Allow LAN**.
4. Click **Save & Restart**.
5. Under **API Tokens**, enter a name (e.g. `agy-agent`), choose scope (`read`, `live`, or `write`), and click **Create Token**.
6. Copy the token (`jlyw_...`) immediately — it is stored **SHA-256 hashed** and shown only once.

### Option B: CLI (no UI clicking)
```bash
# Defaults to --scope read (least privilege); pass --scope live|write explicitly when needed.
npx electron . --create-token --name agy-agent --scope write
```
Prints the raw token once to stdout and exits `0`.

### Option C: Launch with API Enabled via Flags/Env (headless/automation)
```bash
electron . --api-enabled --api-port 8790
# Or allow LAN / Tailscale:
electron . --api-enabled --api-port 8790 --api-allow-lan
# Or via environment variables:
JLYW_API_ENABLED=1 JLYW_API_PORT=8790 JLYW_API_ALLOW_LAN=1 electron .
```
Use `--user-data-dir /path/to/dir` to isolate database/settings in tests.

### Scopes
| Scope | Allowed operations |
| --- | --- |
| `read` | All `GET` endpoints (`/state`, `/songs`, `/scripture`, `/schedule`, `/themes`, `/midi/map`, `/openapi.json`) |
| `live` | `read` + `/live/*`, `/alert`, `/timer` |
| `write` | `read` + `live` + songs/themes/schedule/settings/MIDI/bootstrap/connector mutations |

### Security Rule: Token via Env, Never argv
Always pass the bearer token through an environment variable (default `JLYW_TOKEN`) referenced by `--token-env JLYW_TOKEN`. **Never** pass the raw token as a command-line argument where process listings (`ps`) or shell history can expose it.

---

## 2. Remote API (LAN or Tailscale)

When the AI agent runs on a **different machine** than the worship presentation PC:

1. On the worship PC, turn **Allow LAN** ON (Options → Local API & Tokens → check **Allow LAN**, or launch with `--api-allow-lan` / `JLYW_API_ALLOW_LAN=1`). The server binds to `0.0.0.0:8790`.
2. Note the worship PC's LAN IP (e.g. `192.168.1.50`) or Tailscale IP (e.g. `100.64.10.20`).
3. On the agent machine, export the token in env and point the MCP server at the remote URL:
```bash
export JLYW_TOKEN="jlyw_replace_with_your_token"
node /absolute/path/to/jly-worship/src/mcp/server.js \
  --api http://100.64.10.20:8790 \
  --token-env JLYW_TOKEN
```
Replace `http://100.64.10.20:8790` with `http://127.0.0.1:8790` when running on the same machine.

---

## 3. Per-Agent MCP Setup (Copy-Paste)

Export the token first in your shell or agent environment:
```bash
export JLYW_TOKEN="jlyw_replace_with_your_token"
```

Replace `/absolute/path/to/jly-worship/src/mcp/server.js` with the real path on the agent machine. For remote access, replace `http://127.0.0.1:8790` with `http://<lan-or-tailscale-ip>:8790` (with **Allow LAN** ON).

### Claude Code (`claude mcp add`)
```bash
claude mcp add my-worship \
  -e JLYW_TOKEN="$JLYW_TOKEN" \
  -- node /absolute/path/to/jly-worship/src/mcp/server.js \
  --api http://127.0.0.1:8790 \
  --token-env JLYW_TOKEN
```

### agy / Gemini CLI (`mcp_config.json` `mcpServers`)
```json
{
  "mcpServers": {
    "my-worship": {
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

### Codex CLI (`config.toml` `[mcp_servers]`)
```toml
[mcp_servers.my-worship]
command = "node"
args = [
  "/absolute/path/to/jly-worship/src/mcp/server.js",
  "--api",
  "http://127.0.0.1:8790",
  "--token-env",
  "JLYW_TOKEN"
]

[mcp_servers.my-worship.env]
JLYW_TOKEN = "jlyw_replace_with_your_token"
```

### OpenCode (`opencode.jsonc` `mcp`)
```jsonc
{
  // OpenCode MCP configuration
  "mcp": {
    "my-worship": {
      "type": "local",
      "command": [
        "node",
        "/absolute/path/to/jly-worship/src/mcp/server.js",
        "--api",
        "http://127.0.0.1:8790",
        "--token-env",
        "JLYW_TOKEN"
      ],
      "environment": {
        "JLYW_TOKEN": "{env:JLYW_TOKEN}"
      },
      "enabled": true
    }
  }
}
```

### Hermes (`config.yaml` `mcp_servers`)
```yaml
mcp_servers:
  my-worship:
    command: node
    args:
      - /absolute/path/to/jly-worship/src/mcp/server.js
      - --api
      - http://127.0.0.1:8790
      - --token-env
      - JLYW_TOKEN
    env:
      JLYW_TOKEN: "${JLYW_TOKEN}"
```

### Run MCP Server Directly (Stdio)
```bash
JLYW_TOKEN=jlyw_... node src/mcp/server.js --api http://127.0.0.1:8790 --token-env JLYW_TOKEN
```

---

## 4. Generic REST / curl (Any Other Agent)

Set env vars:
```bash
export API="http://127.0.0.1:8790"   # or http://<lan-or-tailscale-ip>:8790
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

### Add Song & Batch Import Songs
```bash
curl -sS -X POST "$API/songs" \
  -H "Authorization: Bearer $JLYW_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"Amazing Grace","author":"John Newton","lyrics":"Verse 1\nAmazing grace, how sweet the sound"}'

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

### Build Schedule
```bash
curl -sS -X PUT "$API/schedule" \
  -H "Authorization: Bearer $JLYW_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"Sunday Service","items":[{"type":"song","title":"Opening Song","lyrics":"Verse 1\nSing aloud"},{"type":"scripture","reference":"John 3:16","bibleId":"kjv"}]}'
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
