# REPORT_LANE12 — Public OpenAPI 3.1 + Zero-Dep MCP Server + Downloadable JSON

- **Worktree**: `/home/rad-ubuntu/Projects/J-JLYCC/my-worship-fs-lane12`
- **Branch**: `lane12` (not merged, not pushed, `.build-briefs/` not staged)
- **Actions covered**: **168 / 168** keys from `API_ACTIONS` (`src/frontend/components/actions/api.ts`)

## What Changed

1. **OpenAPI 3.1 Generator & Live Endpoint**:
   - `scripts/genApiSpec.ts` — Zero-dep Node 24 TypeScript generator that parses `API_ACTIONS` and `API_*` types into `public/openapi.json` (`3.1.0`, `bearerAuth` + `apiKeyAuth`, `http://127.0.0.1:5506` default server, 10 most-used action examples, `x-myworship-actions` array). Wired into `package.json` (`gen:api-spec` and `prebuild`).
   - `src/electron/utils/api.ts` — Extended existing REST server (`:5506`) to serve `GET /openapi.json` live (no second server added).
2. **MCP Server (zero-dependency JSON-RPC 2.0 over stdio)**:
   - `mcp/my-worship-mcp.mjs` — Generates all **169 tools** (`list_actions` + 168 actions) directly from `openapi.json`. Calls REST API using `MYWORSHIP_URL` (default `http://127.0.0.1:5506`) and `MYWORSHIP_KEY`.
   - `config/building/electron-builder.yaml` — Bundled `mcp/` and `public/openapi.json` via `extraResources` so the MCP server runs straight from the installed app folder.
   - `src/types/IPC/Main.ts` & `src/electron/IPC/responsesMain.ts` — Added `Main.MCP_PATH` IPC to return the exact absolute path to `my-worship-mcp.mjs`.
3. **Security Hardening (`src/electron/utils/api.ts`)**:
   - Default bind `127.0.0.1` (`allowLan` must be explicitly `true` for `0.0.0.0`).
   - Refuses to bind to LAN without a password (`{ ok: false, error: "Password is required when Allow LAN is enabled." }`).
   - Constant-time token compare via SHA-256 + `crypto.timingSafeEqual`.
   - Per-IP failed-auth rate limiter (`createAuthRateLimiter`: 10 failures / 60s -> `429 Too Many Requests` for 60s).
   - Blocks invalid and file-system/shell action patterns (`isBlockedAction`) and `..`/null-byte `path` traversal (`400`).
   - CORS disabled by default (REST has no `cors()` middleware; Socket.IO `cors: { origin: false }`).
   - No secrets logged.
4. **Settings > Connection (`src/frontend/components/settings/tabs/Connection.svelte`)**:
   - Existing API (`companion`) section extended (default OFF) with:
     - WS port input (`REST = +1`)
     - Auto-generated random password on first enable + Show/Hide + Copy
     - `Allow LAN (bind 0.0.0.0)` toggle with warning banner
     - 4 action buttons: **Download OpenAPI JSON**, **Download MCP config JSON**, **Copy curl example**, **Test connection**
     - Paste-ready MCP config JSON (`mcpServers["my-worship"]` with `command: "node"`, absolute script path, `MYWORSHIP_URL`, `MYWORSHIP_KEY` included only on explicit download).
5. **Tests**:
   - `tests/api-mcp.test.mjs` — Spec completeness (168/168 actions, securitySchemes, 10 examples), security checks, and full MCP stdio handshake against an authenticated mock REST server (`initialize`, `notifications/initialized`, `tools/list`, `tools/call next_slide`, `tools/call list_actions`).

## Verification Proof

- `node --test tests/api-mcp.test.mjs`: **3/3 pass**, 0 fail (`221ms`).
- `npm run build`: exit **0** (`genApiSpec.ts` generated 168 actions, Vite frontend, 4 servers, Electron TS, `postbuild` copied `openapi.json`).
- Live compiled `build/electron/utils/api.js` + MCP proof run:
  - `LAN_NO_PWD` -> `{"ok":false,"error":"Password is required when Allow LAN is enabled."}`
  - `STARTED` -> `{"ok":true,"host":"127.0.0.1"}`
  - `GET /openapi.json` -> HTTP **200** (168 actions)
  - `POST /` without key -> HTTP **401**
  - `POST /` with `Authorization: Bearer <key>` (`next_slide`) -> HTTP **204**
  - `POST /` with `x-api-key: <key>` (`next_slide`) -> HTTP **204**
  - `POST /` with `read_file` + `../../etc/passwd` -> HTTP **400**
  - MCP stdio session -> `serverInfo.name = "my-worship"`, **169 tools**, `next_slide` returned `{"ok":true,"status":204,"action":"next_slide"}`
  - Rate limit (12 bad attempts) -> HTTP **429**
- Saved reference artifacts:
  - `/home/rad-ubuntu/Projects/J-JLYCC/worship-reference/api/my-worship-openapi.json` (`138K`)
  - `/home/rad-ubuntu/Projects/J-JLYCC/worship-reference/api/my-worship-mcp.json` (`305` bytes, placeholder key)
- Headless Electron launch on `Xvfb :124`:
  - `Starting My Worship...`, `REMOTE on: 5510`, `STAGE on: 5511`
  - Screenshot: `/home/rad-ubuntu/Projects/J-JLYCC/worship-reference/fs-lane12-main.png` (`137K`)

## TESTED vs NOT TESTED

- **TESTED**:
  - `scripts/genApiSpec.ts` generates 168/168 actions into `public/openapi.json`
  - `node --test tests/api-mcp.test.mjs` (3/3 pass)
  - `npm run build` (exit 0)
  - Live compiled REST server (`GET /openapi.json`, 401/204/400/429, LAN-without-password refusal)
  - Live `mcp/my-worship-mcp.mjs` stdio JSON-RPC session against compiled REST server
  - Headless Electron startup with Remote (`:5510`) and Stage (`:5511`) unaffected
- **NOT TESTED**:
  - Clicking the 4 download/copy/test buttons inside the live GUI Settings > Connection modal
  - Packaging `mcp/` via `electron-builder` into a Windows NSIS installer and running from the installed folder
  - Live LAN (`0.0.0.0`) connection from a second device
  - Remaining diffs vs EasyWorship reference: N/A (lane 12 is headless API/MCP + Settings > Connection integration controls only)

RESULT: DONE
