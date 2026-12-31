# My Worship MCP server

Lets an AI assistant (Claude Desktop, or any MCP client) set up and run My Worship for you.
It is a small Node script with no dependencies. It talks to the My Worship API on this computer.

## What you need

1. My Worship running on the church computer.
2. Node.js 18 or newer (https://nodejs.org).
3. The API turned on: Settings > Connection. Set an API password. Never share it.

## Easiest: let My Worship write the config

Settings > Connection > "Download MCP config" (or "AI setup pack"). It writes a file with the right script path and password.
Copy its `mcpServers` block into the Claude Desktop config below.

## Claude Desktop on Windows (copy and paste)

Open `%APPDATA%\Claude\claude_desktop_config.json` and add:

```json
{
  "mcpServers": {
    "my-worship": {
      "command": "node",
      "args": ["C:\\Users\\YOUR_NAME\\Documents\\my-worship\\mcp\\my-worship-mcp.mjs"],
      "env": {
        "MYWORSHIP_URL": "http://127.0.0.1:5506",
        "MYWORSHIP_KEY": "YOUR_API_PASSWORD"
      }
    }
  }
}
```

- Write every backslash twice in JSON (`C:\\Users\\...`). A folder with spaces in it is fine.
- Restart Claude Desktop. The tools show up under "my-worship".
- `MYWORSHIP_URL` is the API address from Settings > Connection (default port 5506).

## Setup tools

All tools use the same API password as the rest of the API. They are also plain REST actions: `POST /` with `{"action": "<name>", ...}`.

| Tool | What it does |
| --- | --- |
| `get_status` | Version, church info, outputs, Bibles, song and service counts, fail-safe state |
| `set_church_info` | `name`, `ccli`, `logo` (picture file path; also the fail-safe cover) |
| `import_easyworship` | Import EasyWorship 6/7 songs. No `folder` = search the usual places. Or give the `...\Databases\Data` folder |
| `import_songs_from_text` | `songs: [{title, lyrics}]`, blank line between slides. Same title replaces the old song. The library only: songs are not added to the open service unless `addToService: true` |
| `get_outputs` / `set_output` | List outputs (audience / stage). Enable, disable or rename one (`id`, `enabled`, `name`) |
| `get_bibles` / `set_bible` | List Bible translations. Choose the active one by `id` or `name` |
| `set_stage_message` | Short message on the stage screens. Empty `text` clears it |
| `trigger_failsafe` | Cover the audience screens with the logo. `active` true/false, or leave out to toggle |
| `show_bible` | `reference: "John 3:16"`, `"1 Cor 13:4-7"`, `"Juan 3:16"`. `live: false` = preview only |
| `get_songs` | List or search songs (`query`, `limit`) |
| `add_song_to_service` | Add a song to an existing service by name (`song`, `service`) |
| `make_service` | Create a service and add songs by name: `name`, `items: ["Amazing Grace", ...]` |

### Autopilot tools

| Tool | What it does |
| --- | --- |
| `autopilot_status` | Mode, manual-pause seconds left, fail-safe state, pending suggestion, last actions |
| `autopilot_set` | `mode`: `off`, `suggest` or `auto`. Always starts Off after a restart |
| `autopilot_replay` | `jsonl_path`: a recorded transcript file (one `{"s": seconds, "t": "text"}` per line). Runs it through autopilot with no audio. Nothing is shown. Returns what it would do |

The server also exposes every other My Worship API action (next slide, start show, timers, ...). Use `list_actions` to browse.

## Try it

Ask the assistant: "Import our songs from EasyWorship, then make a service called Sunday with Amazing Grace and How Firm a Foundation."

## Two or more AI apps

Only one AI app has live control (changes the screens). The others can only set up: read, import songs, make services.
The first AI app that asks for something live gets it; after that the operator decides in Settings > Connection > AI apps,
where each app also has an off switch. No AI can lift the fail-safe cover or unlock an output.

The app knows an AI by the `x-myworship-ai` header this server sends (`aiClient` in a WebSocket or OSC message).
All clients share one password, so an AI that calls the API itself without that header is treated like Companion.

## Safety

- The API only listens on this computer unless you turn on LAN access, which needs a password.
- Actions that touch files or run commands are blocked by the API.
- A wrong song name in `add_song_to_service` or `make_service` is skipped, not guessed. Check with `get_songs` first.
