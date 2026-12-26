// Each action has one visible control on the main screen, and every control has a name.
import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"

const read = (f) => fs.readFileSync(new URL("../src/frontend/" + f, import.meta.url), "utf8")
const C = (f) => read("components/" + f)
const layout = (name) => JSON.parse(read("components/context/contextMenus.ts").split("contextMenuLayouts")[1].match(new RegExp(`\\n    ${name}: (\\[[^\\]]*\\])`))[1])

test("menus do not repeat a toolbar button", () => {
    // Save, Open (import), Undo, Redo and Search are toolbar buttons
    const onToolbar = ["save", "import_more", "undo", "redo", "quick_search"]
    for (const menu of ["file", "edit", "view", "help", "more_app"]) {
        assert.deepEqual(layout(menu).filter((id) => onToolbar.includes(id)), [], menu)
    }
})

test("Windows shows Help and the extra commands in the menu bar only", () => {
    const top = C("main/Top.svelte")
    assert.ok(top.includes("<HelpGuide showButton={!isWindows} />"))
    assert.match(top, /\{#if !isWindows\}\s*<button class="tb-btn menus context #more_app"/)
    assert.ok(layout("help").includes("how_to"))
    assert.ok(layout("file").includes("import_clipboard") && layout("edit").includes("find_replace") && layout("view").includes("toggle_panels"))
})

test("no second button for lock, quick search, new project, new song, import, list view or open programme", () => {
    assert.ok(!C("output/ShowActions.svelte").includes("outLocked.set"))
    assert.ok(!C("main/Splash.svelte").includes("quickSearchActive"))
    assert.ok(!C("main/Splash.svelte").includes('id="new.project"'))
    assert.ok(!C("main/Splash.svelte").includes('id="new.show"'))
    assert.ok(!C("show/Projects.svelte").includes('<T id="formats.project" />'))
    assert.ok(!C("songs/SongCenter.svelte").includes('class="make"'))
    assert.ok(!C("songs/SongList.svelte").includes('activePopup.set("import")'))
    assert.ok(!C("drawer/Drawer.svelte").includes("toggleGridList"))
    assert.ok(!C("show/ProgrammeWindow.svelte").includes("OpenProgrammeModal"))
})

test("controls that had no accessible name have one", () => {
    assert.match(read("utils/ariaLabels.ts"), /\[role="switch"\]\[data-title\]/)
    assert.equal(C("settings/tabs/Connection.svelte").match(/label="" title=\{server\.name\}/g).length, 2)
    const toggles = C("settings/tabs/AudioRoutingNode.svelte").replace(/<!--.*?-->/gs, "").match(/<MaterialToggleSwitch[\s\S]*?\/>/g)
    assert.deepEqual(toggles.filter((t) => !/title=\{name\}/.test(t)), [])
    assert.match(C("settings/Settings.svelte"), /class="mw-shortcut" type="text" aria-label=/)
    for (const f of ["inputs/MaterialPopupButton.svelte", "inputs/MaterialFilePicker.svelte"]) assert.match(C(f), /button-trigger"\s+aria-label=/)
    assert.match(C("inputs/MaterialRadialPicker.svelte"), /class="inc" aria-label="Increase"/)
    assert.match(C("main/MenuBar.svelte"), /aria-label="Close window"/)
    assert.match(C("settings/tabs/AudioRouting.svelte"), /title="Add channel"/)
    assert.doesNotMatch(C("inputs/Button.svelte"), /tabindex=\{active/)
})

test("a deleted output style or stage layout never reads Not found", () => {
    const item = C("context/ContextItem.svelte")
    assert.equal(item.match(/\$\{outputLabel\(\$(styles|stageShows), \w+\)\}/g).length, 4)
    assert.doesNotMatch(item, /\$(styles|stageShows)\[.*error\.not_found/)
})
