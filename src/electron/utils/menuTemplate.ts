import { app, shell } from "electron"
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
            { label: "Open Recent", click: () => mc("open_recent") },
            { type: "separator" },
            { label: "Save Schedule", click: () => mc("save") },
            { label: "Save Schedule As...", click: () => mc("export_more") },
            { label: "Export Standalone Schedule...", click: () => mc("export_standalone") },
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
            { label: "Go Back", click: () => mc("live_go_back") },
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
            { label: "Add/Remove Demo Data...", click: () => mc("toggle_demo_data") },
            {
                label: "Utilities",
                submenu: [
                    { label: "Reset Songs to Default Theme", click: () => mc("util_reset_songs_theme") },
                    { label: "Rebuild Search Keys", click: () => mc("util_rebuild_search_keys") },
                    { label: "Clear Thumbnail Cache", click: () => mc("util_clear_thumbnails") }
                ]
            }
        ]
    }

    const viewMenu = {
        label: "View",
        submenu: [
            ...(isProd ? [] : [{ role: "reload" }, { role: "toggleDevTools" }, { type: "separator" }]),
            { label: "Preview and Live", type: "checkbox", checked: true, click: () => mc("view_preview_live") },
            { label: "Preview and Live Combined", click: () => mc("view_combined") },
            { label: "Live with Resource Preview", click: () => mc("view_live_resource") },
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
            { label: "Show Getting Started...", click: () => mc("getting_started") },
            {
                label: "Troubleshooting Logs",
                submenu: [
                    { label: "Video Codec Troubleshooting", click: () => mc("log_video") },
                    { label: "PowerPoint Troubleshooting", click: () => mc("log_powerpoint") },
                    { label: "Auto-reporting Troubleshooting", click: () => mc("log_autoreport") },
                    { label: "General Troubleshooting Log", click: () => mc("log_general") }
                ]
            },
            { type: "separator" },
            // TODO(lane-6): offline update / helper dialogs (no network calls)
            { label: "Check for Updates...", enabled: false },
            { label: "Background Helper", enabled: false },
            { type: "separator" },
            { label: "Source code", click: () => shell.openExternal("https://github.com/jlymicentral/jlycc-worship") },
            { label: "License: GPL-3.0", click: () => shell.openExternal("https://github.com/jlymicentral/jlycc-worship/blob/main/LICENSE") },
            { type: "separator" },
            { label: "About My Worship...", click: () => mc("about") }
        ]
    }

    return [...(isMac ? [appMenu] : []), fileMenu, editMenu, liveMenu, profilesMenu, viewMenu, helpMenu]
}
