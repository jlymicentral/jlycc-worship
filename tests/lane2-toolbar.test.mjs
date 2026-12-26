import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, "..")

test("toolbar and live column keep every control, with no FreeShow/EasyWorship branding", () => {
    const top = fs.readFileSync(path.join(ROOT, "src/frontend/components/main/Top.svelte"), "utf8")
    const nav = fs.readFileSync(path.join(ROOT, "src/frontend/components/main/NavTabs.svelte"), "utf8")
    const live = fs.readFileSync(path.join(ROOT, "src/frontend/components/output/LiveTransport.svelte"), "utf8")
    for (const label of ["Open programme", "Remote", "Listen", "Alerts"]) assert.ok(top.includes(`>${label}<`), `Missing toolbar button label: ${label}`)
    for (const label of ["Themes", "Overlays", "Calendar", "Reports", "Views", "New project", "Open / Import", "Quick Search"]) assert.ok(nav.includes(label), `Missing More menu label: ${label}`)
    for (const label of ["Black", "Logo", "Fail-safe", "Clear"]) assert.ok(live.includes(`>${label}<`), `Missing live control: ${label}`)
    assert.ok(live.includes("Go Live") && top.includes("output_window_button"), "Go Live and the screen output switch must stay")
    // keyboard shortcuts press these buttons
    for (const action of ["remote", "listen", "chat", "alerts"]) assert.ok(top.includes(`data-action="${action}"`), `Missing data-action ${action}`)
    assert.ok(nav.includes('data-action="newProject"'), "Missing data-action newProject in NavTabs More menu")
    assert.ok(live.includes('data-action="logo"'))
    assert.ok(top.includes('activePopup.set("alert")'), "Alerts must open alert popup")
    assert.ok(top.includes('settingsTab.set("connection")'), "Remote must open Settings > Connection")
    assert.ok(live.includes("on:click={toggleBlackout}"), "Black must toggle blackout")
    assert.ok(live.includes("clearSlide()"), "Clear must call clearSlide")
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
