// Which AI apps talk to the API, and what each may do. Only one holds live control; the others may
// set up. A client is an AI when it says so (the MCP server does): with one shared password, an AI
// that leaves the mark out looks exactly like Companion.

import fs from "fs"
import path from "path"
import type { AiApp } from "../../types/AiApp"

// everything else, known or not, can change what people see and needs live control
export const SETUP_ACTIONS = new Set([
    // add to the library and the service
    ...["import_easyworship", "import_songs_from_text", "create_show", "create_project", "make_service", "add_song_to_service", "add_to_project"],
    // read only
    ...["get_status", "get_outputs", "get_bibles", "get_songs", "get_shows", "get_show", "get_show_layout", "get_projects", "get_project", "get_categories", "get_plain_text", "get_groups"],
    ...["get_output", "get_output_slide_text", "get_output_group_name", "get_dynamic_value", "get_cleared", "get_media_loop_state"],
    ...["get_playing_video_duration", "get_playing_video_state", "get_playing_video_time", "get_playing_video_time_left"],
    ...["get_playing_audio_duration", "get_playing_audio_time", "get_playing_audio_time_left", "get_playing_audio_data"],
    ...["get_variables", "get_variable", "get_timers", "get_actions", "get_playlists", "get_playlist", "get_slide", "get_thumbnail", "get_slide_thumbnail", "get_pdf_thumbnails"],
    ...["get_autopilot_status", "get_autopilot_replay", "get_chat_messages"]
])

const MARK = "x-myworship-ai"
const MAX_APPS = 20 // the name is whatever the client sends

const clean = (name: unknown) =>
    String(name ?? "")
        .replace(/[^\x20-\x7e]/g, "")
        .trim()
        .slice(0, 40) || "AI app"

// null = not an AI (Companion, a controller, a script)
export function aiName(headers: Record<string, unknown> = {}, ...payloads: any[]): string | null {
    const mark = headers[MARK] ?? payloads.find((p) => p?.aiClient !== undefined)?.aiClient
    return mark === undefined ? null : clean(mark)
}

export class AiApps {
    private apps: Omit<AiApp, "control">[] = []
    // undefined = nobody yet, the first app to ask for something live gets it; after that only the operator moves it
    private holder: string | undefined
    private file = ""

    open(dir: string) {
        const file = path.join(dir, "ai-apps.json")
        if (this.file === file) return
        this.file = file
        if (!fs.existsSync(file)) return this.save()
        try {
            const saved = JSON.parse(fs.readFileSync(file, "utf8"))
            this.apps = saved.apps.map((a: AiApp) => ({ name: clean(a.name), enabled: a.enabled !== false, lastSeen: Number(a.lastSeen) || 0 }))
            this.holder = saved.holder
        } catch (err) {
            console.error("AI apps: could not read the list, nobody has live control", err)
            this.holder = ""
        }
    }

    private save() {
        if (!this.file) return
        try {
            fs.writeFileSync(this.file, JSON.stringify({ holder: this.holder, apps: this.apps }))
        } catch (err) {
            console.error("AI apps: could not save the list", err)
        }
    }

    check(name: string, action: string): "holder" | "setup" | { refused: string } {
        let app = this.apps.find((a) => a.name === name)
        const isNew = !app
        if (!app) {
            if (this.apps.length >= MAX_APPS) return { refused: "Too many AI apps are listed in My Worship (Settings > Connection)." }
            this.apps.push((app = { name, enabled: true, lastSeen: 0 }))
        }
        app.lastSeen = Date.now()

        const live = !SETUP_ACTIONS.has(action)
        const claim = app.enabled && live && this.holder === undefined
        if (claim) this.holder = name
        if (isNew || claim) this.save()

        if (!app.enabled) return { refused: "The operator switched this AI app off in My Worship (Settings > Connection)." }
        if (this.holder === name) return "holder"
        if (!live) return "setup"
        return { refused: "This AI app does not have live control, so it can only set up (import songs, make services). The operator can give it live control in My Worship (Settings > Connection)." }
    }

    list(): AiApp[] {
        return this.apps.map((a) => ({ ...a, control: a.name === this.holder }))
    }

    // the operator's switches, never reachable from the API
    set(name: string, change: { enabled?: boolean; control?: boolean }) {
        const app = this.apps.find((a) => a.name === name)
        if (!app) return
        if (change.enabled !== undefined) app.enabled = change.enabled
        if (change.control) {
            app.enabled = true
            this.holder = name
        } else if ((change.control === false || change.enabled === false) && this.holder === name) this.holder = ""
        this.save()
    }
}

export const aiApps = new AiApps()
