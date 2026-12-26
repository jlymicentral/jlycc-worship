import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"

const read = (file) => fs.readFileSync(new URL("../src/frontend/" + file, import.meta.url), "utf8")
const body = (source, name) => source.slice(source.indexOf(`function ${name}(`), source.indexOf("\n    }\n", source.indexOf(`function ${name}(`)))

test("Service and New go to the Show tab, not just the show page", () => {
    const top = read("components/main/Top.svelte")
    const nav = read("components/main/NavTabs.svelte")
    assert.ok(body(top, "openService").includes('openNavTab("show"'), "openService")
    assert.ok(body(nav, "handleNewProject").includes('openNavTab("show"'), "handleNewProject")
})

test("Gumawa ng kanta keeps nothing in the component that a tab switch would lose", () => {
    const make = read("components/songs/MakeSong.svelte")
    for (const name of ["tab", "title", "lyrics", "query", "draft", "searching", "error", "matches"]) assert.ok(!new RegExp(`\\blet ${name}\\b`).test(make), name)
    assert.ok(!read("components/songs/SongList.svelte").includes("let category"), "category filter")
})

test("song details are changed through history, so Undo reverts them", () => {
    assert.ok(read("components/songs/Inspector.svelte").includes("setSongDetail("))
    assert.ok(read("components/drawer/Drawer.svelte").includes("if ($drawer.height > minHeight) return"), "typing in the library search must not close an open drawer")
})
