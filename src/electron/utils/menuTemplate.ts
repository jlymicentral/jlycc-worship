import { app } from "electron"
import { isMac, isProd } from ".."
import { ToMain } from "../../types/IPC/ToMain"
import type { Dictionary } from "../../types/Settings"
import { sendToMain } from "../IPC/main"

const mc = (id: string) => sendToMain(ToMain.MENU, id)

// Builds the EW8-structured native menu matching worship-reference/live-ew-menus.txt
// ("My Worship" branding; dark-only; unimplemented items stay disabled with TODO(lane-N)).
export function template(_strings: Dictionary = {}): any[] {
    const appName = app?.name || "My Worship"

    const appMenu = {
        label: appName,
        submenu: [
            { label: "About My Worship...", click: () => mc("about") },
            { label: "Settings...", click: () => mc("settings") },
            { type: "separator" },
            { role: "services" },
            { type: "separator" },
            { label: "Hide My Worship", role: "hide" },
            { label: "Hide Others", role: "hideOthers" },
            { label: "Show All", role: "unhide" },
            { type: "separator" },
            { label: "Quit My Worship", click: () => mc("quit") }
        ]
    }

    const fileMenu = {
        label: "File",
        submenu: [
            {
                label: "New",
                submenu: [
                    { label: "New Schedule", click: () => mc("new_schedule") },
                    { label: "New Song...", click: () => mc("new_song") },
                    { label: "New Presentation...", click: () => mc("new_presentation") },
                    // TODO(lane-4): SongSelect import flow
                    { label: "New Song from SongSelect...", enabled: false }
                ]
            },
            { label: "Open Schedule", click: () => mc("import_more") },
            // TODO(lane-3): recent schedules submenu
            { label: "Open Recent", enabled: false },
            { type: "separator" },
            { label: "Save Schedule", click: () => mc("save") },
            { label: "Save Schedule As...", click: () => mc("export_more") },
            { label: "Export Standalone Schedule...", click: () => mc("export_more") },
            { label: "Close Schedule", click: () => mc("close_schedule") },
            { type: "separator" },
            {
                label: "Reports and Printing",
                submenu: [
                    { label: "Print Schedule Report (Summary)...", click: () => mc("report_summary") },
                    { label: "Print Schedule Report (Details)...", click: () => mc("report_summary") },
                    { label: "Print Song Activity Report...", click: () => mc("report_activity") },
                    { label: "Print Song List Report...", click: () => mc("report_songs") },
                    { type: "separator" },
                    { label: "Save Schedule Report (Summary)...", click: () => mc("report_summary") },
                    { label: "Save Schedule Report (Details)...", click: () => mc("report_summary") },
                    { label: "Save Song Activity Report...", click: () => mc("report_activity") },
                    { label: "Save Song List Report...", click: () => mc("report_songs") }
                ]
            },
            ...(isMac
                ? []
                : [
                      { type: "separator" },
                      { label: "Settings...", click: () => mc("settings") },
                      { label: "Quit", click: () => mc("quit") }
                  ])
        ]
    }

    const editMenu = {
        label: "Edit",
        submenu: [
            { label: "Undo", click: () => mc("undo") },
            { label: "Redo", click: () => mc("redo") },
            { type: "separator" },
            { label: "Cut", click: () => mc("cut") },
            { label: "Copy", click: () => mc("copy") },
            { label: "Paste", click: () => mc("paste") },
            { label: "Delete", click: () => mc("delete") },
            { type: "separator" },
            { label: "Select All", click: () => mc("selectAll") }
        ]
    }

    const liveMenu = {
        label: "Live",
        submenu: [
            // TODO(lane-2): decoupled Preview -> Go Live
            { label: "Go Live", enabled: false },
            // TODO(lane-2): return to previous live item
            { label: "Go Back", enabled: false },
            { type: "separator" },
            // TODO(lane-2): dedicated Logo layer toggle
            { label: "Show Logo on Live Output", enabled: false },
            { label: "Black on Live Output", click: () => mc("live_black") },
            { label: "Clear Text on Live Output", click: () => mc("live_clear_text") },
            { type: "separator" },
            { label: "Show Live Output", click: () => mc("live_toggle_output") }
        ]
    }

    const profilesMenu = {
        label: "Profiles",
        submenu: [
            // TODO(lane-6): dynamic profile quick-switch list
            { label: "Default", type: "checkbox", checked: true, enabled: false },
            { label: "Profiles Manager...", click: () => mc("open_profiles") },
            // TODO(lane-6): add/remove demo data utility
            { label: "Add/Remove Demo Data...", enabled: false },
            {
                label: "Utilities",
                submenu: [
                    // TODO(lane-6): profile maintenance utilities
                    { label: "Reset Songs to Default Theme", enabled: false },
                    { label: "Rebuild Search Keys", enabled: false },
                    { label: "Clear Thumbnail Cache", enabled: false }
                ]
            }
        ]
    }

    const viewMenu = {
        label: "View",
        submenu: [
            ...(isProd ? [] : [{ role: "reload" }, { role: "toggleDevTools" }, { type: "separator" }]),
            // TODO(lane-2): EW8 workspace view layouts
            { label: "Preview and Live", type: "checkbox", checked: true, enabled: false },
            { label: "Preview and Live Combined", enabled: false },
            { label: "Live with Resource Preview", enabled: false },
            { type: "separator" },
            { label: "Show", click: () => mc("page_show") },
            { label: "Edit", click: () => mc("page_edit") },
            { label: "Stage", click: () => mc("page_stage") },
            { label: "Settings...", click: () => mc("settings") },
            { type: "separator" },
            { label: "Toggle Focus mode", click: () => mc("focus_mode") },
            ...(isMac ? [] : [{ label: "Toggle Fullscreen", role: "togglefullscreen" }])
        ]
    }

    const helpMenu = {
        label: "Help",
        submenu: [
            { label: "My Worship Help", click: () => mc("shortcuts") },
            { label: "Show Getting Started...", click: () => mc("quick_start_guide") },
            {
                label: "Troubleshooting Logs",
                submenu: [
                    // TODO(lane-6): offline troubleshooting log viewers
                    { label: "Video Codec Troubleshooting", enabled: false },
                    { label: "PowerPoint Troubleshooting", enabled: false },
                    { label: "Auto-reporting Troubleshooting", enabled: false },
                    { label: "General Troubleshooting Log", enabled: false }
                ]
            },
            { type: "separator" },
            // TODO(lane-6): offline update / helper dialogs (no network calls)
            { label: "Check for Updates...", enabled: false },
            { label: "Background Helper", enabled: false },
            { type: "separator" },
            { label: "About My Worship...", click: () => mc("about") }
        ]
    }

    return [...(isMac ? [appMenu] : []), fileMenu, editMenu, liveMenu, profilesMenu, viewMenu, helpMenu]
}
