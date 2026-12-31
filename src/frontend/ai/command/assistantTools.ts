// Single generic registry of AI assistant tools, shared with mcp/my-worship-mcp.mjs via mcp/assistant-tools.mjs.
// Pure (no stores). Both assistantPlan.ts (planning/schema/prompt) and CommandChatbox.svelte (2-step confirm) read this.
import { ASSISTANT_TOOLS } from "../../../../mcp/assistant-tools.mjs"

export type ToolRisk = "normal" | "high"

export interface ToolSpec {
    risk: ToolRisk
    prompt: string
}

export const ALLOWED_PAGES = ["show", "edit", "reflow", "draw", "stage", "calendar", "settings"] as const
export const ALLOWED_DRAWER_TABS = ["shows", "media", "overlays", "audio", "scripture", "calendar", "timers", "templates", "functions"] as const
export const ALLOWED_SETTINGS_TABS = ["general", "display_settings", "styles", "audio", "connection", "files", "profiles", "ai", "other", "share", "listen", "theme"] as const
export const ALLOWED_POPUPS = [
    "chord_book",
    "song_style",
    "about",
    "shortcuts",
    "history",
    "find_replace",
    "import",
    "export",
    "reports",
    "ds_monitor",
    "connect",
    "timer",
    "manage_groups",
    "manage_fonts",
    "manage_tags",
    "ai_connect"
] as const
export const ALLOWED_SERVERS = ["stage", "remote", "controller", "output_stream"] as const

export const TOOL_REGISTRY: Record<string, ToolSpec> = ASSISTANT_TOOLS
export const ALL_TOOL_NAMES = Object.keys(TOOL_REGISTRY)
