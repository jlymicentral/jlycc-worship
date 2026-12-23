# My Worship — Round 3 Report

Repo: `~/work/jly-worship` (branch `main`, not pushed).

## Built

1. **BRIEF2-addendum1 (`2c6be80`)**
   - Updated [docs/AI-SETUP.md](docs/AI-SETUP.md) with copy-paste snippets for:
     - Claude Code (`claude mcp add`)
     - agy / Gemini CLI (`mcp_config.json` `mcpServers`)
     - Codex CLI (`config.toml` `[mcp_servers]`)
     - OpenCode (`opencode.jsonc` `mcp`)
     - Hermes (`config.yaml` `mcp_servers`)
     - Generic REST / curl
   - Added remote API section (LAN / Tailscale `--api http://<ip>:8790`, **Allow LAN** ON, token passed via env `JLYW_TOKEN` and `--token-env`, never argv).
   - Added [tests/ai-setup.test.js](tests/ai-setup.test.js) to parse-test JSON, JSONC, TOML (`python3.12` `tomllib`), and YAML (`ruby` `yaml`).

2. **Real E2E Proof (`8810606`)**
   - Added runtime CLI/env flags in [src/main/main.js](src/main/main.js): `--user-data-dir`, `--api-enabled`/`JLYW_API_ENABLED=1`, `--api-port`/`JLYW_API_PORT`, `--api-allow-lan`/`JLYW_API_ALLOW_LAN=1`, plus startup log `[api] listening http://<host>:<port> (allowLan=...)`.
   - Ran real `electron .` against temp `userData` dir and ephemeral port, created token with `--create-token`, executed curl calls (`POST /setup/bootstrap`, `POST /songs`, `GET /scripture?ref=John%203:16&bible=kjv`, `PUT /schedule`, `POST /live/goto`, `POST /live/next`, `GET /state`), spawned `src/mcp/server.js` over stdio JSON-RPC (`initialize`, `lookup_scripture`, `live_command prev`, `get_state`), tested LAN bind on `0.0.0.0` via Mac LAN IP `192.168.18.14`, and killed app cleanly.
   - Saved full transcript (token redacted) in [docs/E2E-PROOF.md](docs/E2E-PROOF.md).

3. **Rename to "My Worship" (`7edadbb`)**
   - Applied after E2E commit so earlier commits stayed clean.
   - Updated `package.json` (`name: "my-worship"`, `build.productName: "My Worship"`, `build.appId: "org.jlycc.myworship"`), `package-lock.json`, `.github/workflows/build-win.yml` (`my-worship-win-x64`), `src/main/*`, `src/db/store.js`, `src/mcp/server.js` (`my-worship-mcp`), `src/renderer/*`, `tests/mcp-server.test.js`, `tests/store.test.js`, `docs/AI-SETUP.md`, `docs/BIBLES.md`, `docs/DESIGN.md`.
   - Remaining intentional `git grep -n -i "jly worship\|jlycc worship\|jly-worship\|jlyworship"` hits:
     - `BRIEF.md` (historical brief, untracked briefings unchanged)
     - `REPORT.md`, `REPORT2.md` (historical Phase 1 / 1.5 reports)
     - `docs/E2E-PROOF.md:81` (historical real stdout before rename commit: `jly-worship-mcp`)
     - `docs/AI-SETUP.md` (7 lines showing example repo path `/absolute/path/to/jly-worship/src/mcp/server.js`)

## Tested

- `npm test` (after rename): **26 pass / 0 fail** (5 AI setup snippet parse tests + 21 existing unit/integration tests).
- `npm run smoke` (after rename): **SMOKE OK** (exit 0).
- Real E2E proof (before rename): **11/11 steps succeeded** (token create, localhost API ephemeral port, 7 curl calls, MCP stdio 3 tool calls, LAN bind `0.0.0.0` via `192.168.18.14`).
- `contextIsolation: true` and `nodeIntegration: false` kept unchanged.

## NOT Tested

- Real end-to-end invocation by each external agent binary (Claude Code, agy/Gemini CLI, Codex CLI, OpenCode, Hermes) — only config snippet syntax was parse-tested.
- Accessing the LAN-bound API from a **separate physical machine** or over Tailscale (verified on same Mac via `192.168.18.14`).
- Rebuilding the Windows NSIS / dir artifact after the rename (not requested in BRIEF3; CI workflow artifact name updated).
- Live `app.jlycc.org` connector endpoint (schema still not wired).

## Assumptions

- `.jlyw` schedule file extension kept for backward compatibility (dialog filter label renamed to `My Worship Schedule`).
- DB filename updated to `my-worship.db` (no installed users yet).
- Git remote repo name `jlycc-worship` and local directory `~/work/jly-worship` left unchanged.
- Env var `JLYW_TOKEN` and token prefix `jlyw_` kept unchanged for compatibility with existing CLI/MCP/API docs and scripts.

RESULT: DONE
