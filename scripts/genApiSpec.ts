/**
 * Generate OpenAPI 3.1 specification (public/openapi.json) directly from
 * src/frontend/components/actions/api.ts (API_ACTIONS + API_* types).
 *
 * Run with: node scripts/genApiSpec.ts
 */
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "..")
const API_TS_PATH = path.join(ROOT, "src/frontend/components/actions/api.ts")
const OUT_PATH = path.join(ROOT, "public/openapi.json")
const PKG_PATH = path.join(ROOT, "package.json")

const DESCRIPTIONS: Record<string, string> = {
    get_autopilot_status: "Autopilot state: mode (off, suggest, auto), manual-pause seconds left, fail-safe, pending suggestion, last actions.",
    autopilot_set: "Set autopilot mode: off, suggest (shows a chip, F7 accepts) or auto (shows verses and song slides by itself). Always off after a restart.",
    get_autopilot_replay: "Replay recorded transcript lines [{s: seconds, t: text}] through autopilot without audio and without showing anything. start=true begins a new replay. Returns what it would do.",
    get_status: "First-time setup: app version, church info, outputs, Bibles, song and service counts, fail-safe state.",
    set_church_info: "Set the church name, CCLI license number and logo (file path on this computer). The logo is also the fail-safe cover picture.",
    import_easyworship: "Import songs from EasyWorship 6/7. No folder = search the usual Windows locations; or give the Databases\\Data folder that holds SongWords.db.",
    import_songs_from_text: "Create songs from plain text. songs = [{title, lyrics}], blank line between slides, same title replaces the old song. Songs go to the library only; addToService=true also adds them to the active service.",
    get_outputs: "List outputs with id, name, enabled and type (audience or stage).",
    set_output: "Enable or disable an output and/or rename it.",
    get_bibles: "List installed Bible translations and which one is active.",
    set_bible: "Choose the active Bible translation by id or name.",
    set_stage_message: "Show a short message on the stage screens. Empty text clears it. Uses the auto-clear and flash settings.",
    trigger_failsafe: "Cover the audience outputs with the fail-safe logo (active true/false, or no value to toggle).",
    show_bible: 'Show a Bible reference such as "John 3:16", "1 Cor 13:4-7" or "Juan 3:16" (live = false opens it as preview only).',
    get_songs: "List or search songs by name (query, limit).",
    add_song_to_service: "Add a song (by name) to an existing service (project, by name).",
    make_service: 'Create a service (project) and add songs by name in order: items = ["Amazing Grace", ...].',
    next_slide: "Advance all active outputs to the next slide.",
    previous_slide: "Move all active outputs to the previous slide.",
    random_slide: "Jump to a random slide in the active show.",
    index_select_slide: "Select a slide by 1-based index (optional showId/layoutId).",
    name_select_slide: "Select a slide by group or label name.",
    id_select_group: "Jump to a slide group by ID.",
    disable_slide: "Enable, disable, or toggle a slide by index.",
    start_show: "Start presenting a show by ID.",
    id_select_show: "Select a show by ID without starting output.",
    name_select_show: "Select a show by name.",
    id_select_project: "Select a project by ID.",
    index_select_project: "Select a project by 1-based index.",
    name_select_project: "Select a project by name.",
    next_project_item: "Select the next item in the active project.",
    previous_project_item: "Select the previous item in the active project.",
    index_select_project_item: "Select a project item by 1-based index.",
    name_start_project_item: "Start a project item by name.",
    clear_all: "Clear all outputs (background, slide, overlays, audio, timers).",
    clear_background: "Clear background media on active outputs.",
    clear_slide: "Clear slide text on active outputs.",
    clear_overlays: "Clear all overlays on active outputs.",
    clear_overlay: "Clear a specific overlay by ID.",
    clear_audio: "Stop all playing audio and playlists.",
    clear_next_timer: "Clear active next-slide timers.",
    clear_scene: "Clear a scene by ID.",
    clear_drawing: "Clear drawing overlay.",
    restore_output: "Restore the previously cleared output.",
    lock_output: "Lock or unlock output updates.",
    get_shows: "List all shows.",
    get_show: "Get details for a show by ID.",
    get_projects: "List all projects.",
    get_project: "Get details for a project by ID.",
    get_categories: "List all categories.",
    get_output: "Get current output state.",
    get_output_slide_text: "Get text of the currently displayed slide.",
    get_output_group_name: "Get group name of the currently displayed slide.",
    get_cleared: "Get cleared state flags for active outputs.",
    start_scripture: "Display a scripture reference.",
    scripture_next: "Advance to the next scripture verse.",
    scripture_previous: "Return to the previous scripture verse.",
    change_volume: "Set or adjust audio volume.",
    mute: "Mute or unmute audio.",
    play_audio: "Play an audio file.",
    pause_audio: "Pause an audio file.",
    stop_audio: "Stop an audio file.",
    start_timer: "Start a timer.",
    pause_timers: "Pause all timers.",
    stop_timers: "Stop all timers.",
    create_show: "Create a new show from plain text. Songs get 2 lines per slide. For a song: search get_shows first; if absent, search the web, show the source, and call this only after the operator approves the lyrics.",
    create_project: "Create a new project."
}

const EXAMPLES: Record<string, { summary: string; value: Record<string, unknown> }> = {
    next_slide: { summary: "Advance to next slide", value: { action: "next_slide" } },
    previous_slide: { summary: "Go to previous slide", value: { action: "previous_slide" } },
    start_show: { summary: "Start a show by ID", value: { action: "start_show", id: "show-123" } },
    clear_all: { summary: "Clear all outputs", value: { action: "clear_all" } },
    id_select_project: { summary: "Select project by ID", value: { action: "id_select_project", id: "proj-123" } },
    index_select_slide: { summary: "Jump to slide 2 (1-based)", value: { action: "index_select_slide", index: 2 } },
    name_select_show: { summary: "Select show by name", value: { action: "name_select_show", value: "Amazing Grace" } },
    clear_background: { summary: "Clear background layer", value: { action: "clear_background" } },
    clear_slide: { summary: "Clear slide text layer", value: { action: "clear_slide" } },
    get_shows: { summary: "List all shows", value: { action: "get_shows" } }
}

function humanize(name: string): string {
    const words = name.replace(/_/g, " ").trim()
    return words.charAt(0).toUpperCase() + words.slice(1) + "."
}

function parseFieldType(rawType: string): Record<string, unknown> {
    const t = rawType.replace(/\/\/.*$/gm, "").trim()
    const parts = t
        .split("|")
        .map((p) => p.trim().replace(/^["']|["']$/g, ""))
        .filter(Boolean)

    // String literal union
    if (parts.length > 1 && t.includes('"')) {
        const hasStr = parts.some((p) => p === "string")
        const hasNum = parts.some((p) => p === "number")
        const hasBool = parts.some((p) => p === "boolean")
        if (!hasStr && !hasNum && !hasBool) {
            return { type: "string", enum: parts }
        }
        const types = new Set<string>()
        if (hasStr || t.includes('"')) types.add("string")
        if (hasNum) types.add("number")
        if (hasBool) types.add("boolean")
        return { type: types.size === 1 ? [...types][0] : [...types] }
    }

    if (t === "string") return { type: "string" }
    if (t === "number") return { type: "number" }
    if (t === "boolean") return { type: "boolean" }
    if (t === "string[]") return { type: "array", items: { type: "string" } }
    if (t.endsWith("[]")) return { type: "array", items: { type: "object" } }
    if (t === "any" || t === "unknown") return {}
    if (t.startsWith("string") && t.includes("number")) return { type: ["string", "number"] }
    return { type: "string" }
}

function parseObjectBody(body: string): { properties: Record<string, unknown>; required: string[] } {
    const properties: Record<string, unknown> = {}
    const required: string[] = []
    const cleaned = body.replace(/\/\/[^\n]*/g, "")

    // Split by newline or semicolon at top brace level
    const tokens: string[] = []
    let depth = 0
    let cur = ""
    for (let i = 0; i < cleaned.length; i++) {
        const ch = cleaned[i]
        if (ch === "{") depth++
        else if (ch === "}") depth--
        if (depth === 0 && (ch === ";" || ch === "\n")) {
            if (cur.trim()) tokens.push(cur.trim())
            cur = ""
        } else {
            cur += ch
        }
    }
    if (cur.trim()) tokens.push(cur.trim())

    for (const token of tokens) {
        const m = token.match(/^([a-zA-Z0-9_]+)(\?)?\s*:\s*([\s\S]+)$/)
        if (!m) continue
        const [, prop, optional, typeStr] = m
        properties[prop] = parseFieldType(typeStr)
        if (!optional) required.push(prop)
    }

    return { properties, required }
}

function parseApiTypes(source: string): Record<string, { type: string; properties: Record<string, unknown>; required: string[]; additionalProperties: boolean }> {
    const types: Record<string, { type: string; properties: Record<string, unknown>; required: string[]; additionalProperties: boolean }> = {}

    const typeRe = /(?:export\s+)?type\s+(API_[a-zA-Z0-9_]+)\s*=\s*\{([\s\S]*?)\}/g
    let m: RegExpExecArray | null
    while ((m = typeRe.exec(source)) !== null) {
        const [, typeName, body] = m
        const { properties, required } = parseObjectBody(body)
        types[typeName] = { type: "object", properties, required, additionalProperties: true }
    }

    // Also handle ChatPayload and API_midi fallback shapes
    types.API_midi = {
        type: "object",
        properties: {
            type: { type: "string", enum: ["noteon", "noteoff", "control"] },
            note: { type: "number" },
            velocity: { type: "number" },
            channel: { type: "number" }
        },
        required: ["type"],
        additionalProperties: true
    }
    types.ChatPayload = {
        type: "object",
        properties: {
            text: { type: "string" },
            sender: { type: "string" },
            options: { type: "array", items: { type: "string" } },
            callbackUrl: { type: "string" }
        },
        required: ["text"],
        additionalProperties: true
    }

    return types
}

function extractApiActions(source: string): Array<{ name: string; paramType: string | null; inlineBody: string | null }> {
    const startIdx = source.indexOf("export const API_ACTIONS = {")
    if (startIdx < 0) throw new Error("Could not find API_ACTIONS in api.ts")
    const braceStart = source.indexOf("{", startIdx)

    let depth = 0
    let braceEnd = -1
    for (let i = braceStart; i < source.length; i++) {
        if (source[i] === "{") depth++
        else if (source[i] === "}") {
            depth--
            if (depth === 0) {
                braceEnd = i
                break
            }
        }
    }
    if (braceEnd < 0) throw new Error("Could not find closing brace of API_ACTIONS")

    const block = source.slice(braceStart + 1, braceEnd)
    const actions: Array<{ name: string; paramType: string | null; inlineBody: string | null }> = []

    for (const rawLine of block.split("\n")) {
        const line = rawLine.trim()
        if (!line || line.startsWith("//")) continue
        const m = line.match(/^([a-z][a-z0-9_]*)\s*:\s*\(([^)]*)\)\s*=>/)
        if (!m) continue
        const [, name, params] = m
        const inlineMatch = params.match(/data\s*:\s*\{([\s\S]*?)\}/)
        if (inlineMatch) {
            actions.push({ name, paramType: null, inlineBody: inlineMatch[1] })
            continue
        }
        const typeMatch = params.match(/data\s*:\s*(API_[a-zA-Z0-9_]+|ChatPayload)/)
        actions.push({ name, paramType: typeMatch ? typeMatch[1] : null, inlineBody: null })
    }
    return actions
}

function buildSpec() {
    const pkg = JSON.parse(fs.readFileSync(PKG_PATH, "utf8"))
    const source = fs.readFileSync(API_TS_PATH, "utf8")
    const typeSchemas = parseApiTypes(source)
    const actions = extractApiActions(source)

    const schemas: Record<string, unknown> = {
        ActionResponse: {
            type: "object",
            description: "JSON response returned by get_* actions (other actions return 204 No Content).",
            additionalProperties: true
        },
        ErrorResponse: {
            type: "object",
            properties: {
                status: { type: "integer" },
                error: { type: "string" }
            },
            required: ["status", "error"]
        }
    }

    const actionEntries: Array<{ name: string; description: string; inputSchema: Record<string, unknown> }> = []
    const oneOfRefs: Array<{ $ref: string }> = []

    for (const act of actions) {
        let baseSchema: { type: string; properties: Record<string, unknown>; required: string[]; additionalProperties: boolean }
        if (act.inlineBody) {
            const parsed = parseObjectBody(act.inlineBody)
            baseSchema = { type: "object", properties: parsed.properties, required: parsed.required, additionalProperties: true }
        } else if (act.paramType && typeSchemas[act.paramType]) {
            baseSchema = typeSchemas[act.paramType]
        } else {
            baseSchema = { type: "object", properties: {}, required: [], additionalProperties: false }
        }

        const desc = DESCRIPTIONS[act.name] || humanize(act.name)
        const schemaName = `Action_${act.name}`

        schemas[schemaName] = {
            type: "object",
            description: desc,
            properties: {
                action: { type: "string", const: act.name },
                ...baseSchema.properties
            },
            required: ["action", ...baseSchema.required]
        }
        oneOfRefs.push({ $ref: `#/components/schemas/${schemaName}` })

        actionEntries.push({
            name: act.name,
            description: desc,
            inputSchema: {
                type: "object",
                properties: { ...baseSchema.properties },
                required: [...baseSchema.required]
            }
        })
    }

    return {
        openapi: "3.1.0",
        info: {
            title: "My Worship REST API",
            version: pkg.version || "0.5.0",
            description: "Local/LAN REST API for controlling My Worship. Authenticate with Bearer token or x-api-key header when a password is configured."
        },
        servers: [
            {
                url: "http://127.0.0.1:5506",
                description: "Local My Worship REST API (default WS port 5505 + 1)"
            }
        ],
        security: [{ bearerAuth: [] }, { apiKeyAuth: [] }],
        components: {
            securitySchemes: {
                bearerAuth: {
                    type: "http",
                    scheme: "bearer",
                    description: "API password sent as Authorization: Bearer <MYWORSHIP_KEY>"
                },
                apiKeyAuth: {
                    type: "apiKey",
                    in: "header",
                    name: "x-api-key",
                    description: "API password sent in the x-api-key header"
                }
            },
            schemas
        },
        paths: {
            "/": {
                post: {
                    summary: "Execute a My Worship action",
                    operationId: "executeAction",
                    requestBody: {
                        required: true,
                        content: {
                            "application/json": {
                                schema: { oneOf: oneOfRefs },
                                examples: EXAMPLES
                            }
                        }
                    },
                    responses: {
                        "200": {
                            description: "Action result (for get_* actions and send_chat_message)",
                            content: {
                                "application/json": {
                                    schema: { $ref: "#/components/schemas/ActionResponse" }
                                }
                            }
                        },
                        "204": { description: "Action executed with no response body" },
                        "400": {
                            description: "Missing, invalid, or blocked action",
                            content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorResponse" } } }
                        },
                        "401": {
                            description: "Unauthorized (missing or invalid API key)",
                            content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorResponse" } } }
                        },
                        "429": {
                            description: "Too many failed authentication attempts",
                            content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorResponse" } } }
                        }
                    }
                }
            },
            "/openapi.json": {
                get: {
                    summary: "Download this OpenAPI 3.1 specification",
                    operationId: "getOpenApiSpec",
                    security: [],
                    responses: {
                        "200": { description: "OpenAPI 3.1 JSON document" }
                    }
                }
            }
        },
        "x-myworship-actions": actionEntries
    }
}

const spec = buildSpec()
fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true })
fs.writeFileSync(OUT_PATH, JSON.stringify(spec, null, 2) + "\n", "utf8")
console.log(`Generated ${OUT_PATH} with ${spec["x-myworship-actions"].length} actions.`)
