import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "..")

test("toolbar and live column keep every control, with no FreeShow/EasyWorship branding", () => {
    const top = fs.readFileSync(path.join(ROOT, "src/frontend/components/main/Top.svelte"), "utf8")
    const dock = fs.readFileSync(path.join(ROOT, "src/frontend/components/main/ServiceLibraryDock.svelte"), "utf8")
    for (const label of ["Open programme", "Remote", "Listen", "Alerts", "Timers", "Team"]) assert.ok(top.includes(label), `Missing toolbar control: ${label}`)
    for (const label of ["Songs", "Scriptures", "Media", "Presentations", "Themes", "Overlays"]) assert.ok(dock.includes(label), `Missing library dock tab: ${label}`)
    for (const label of ["Calendar", "Reports", "Views", "New project", "Open / Import", "Quick Search"]) assert.ok(top.includes(label), `Missing More menu label: ${label}`)
    for (const label of ["LIVE", "BLACK", "CLEAR", "LOGO"]) assert.ok(top.includes(`>${label}<`), `Missing top transport control: ${label}`)
    assert.ok(top.includes("handleGoLive") && top.includes("output_window_button"), "Go Live and the screen output switch must stay")
    // keyboard shortcuts press these buttons
    for (const action of ["remote", "listen", "chat", "alerts", "logo", "newProject"]) assert.ok(top.includes(`data-action="${action}"`), `Missing data-action ${action}`)
    assert.ok(top.includes('activePopup.set("alert")'), "Alerts must open alert popup")
    assert.ok(top.includes('settingsTab.set("connection")'), "Remote must open Settings > Connection")
    assert.ok(top.includes("on:click={toggleBlackout}"), "Black must toggle blackout")
    assert.ok(top.includes("clearSlide()"), "Clear must call clearSlide")
    assert.equal(/freeshow|easyworship/i.test(top), false, "No FreeShow/EasyWorship text in Top.svelte")
})

test("View menu preserves Show, Edit, Stage, and Settings navigation", () => {
    const menu = fs.readFileSync(path.join(ROOT, "src/electron/utils/menuTemplate.ts"), "utf8")
    const click = fs.readFileSync(path.join(ROOT, "src/frontend/components/context/menuClick.ts"), "utf8")
    for (const id of ["page_show", "page_edit", "page_stage", "settings"]) {
        assert.ok(menu.includes(`mc("${id}")`), `Missing menu action ${id}`)
    }
    assert.ok(click.includes('page_show: () => activePage.set("show")'))
    assert.ok(click.includes('page_edit: () => activePage.set("edit")'))
    assert.ok(click.includes('page_stage: () => activePage.set("stage")'))
})
