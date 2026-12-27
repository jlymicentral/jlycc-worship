import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"

const read = (file) => fs.readFileSync(new URL("../src/frontend/" + file, import.meta.url), "utf8")

test("Auto Fire has one switch, on by default, and is used by the lineup and the Bible", () => {
    assert.ok(read("components/settings/tabs/General.svelte").includes('checked={autoFireEnabled($special)} defaultValue={true} on:change={(e) => updateSpecial(e.detail, "autoFire", true)}'))
    assert.ok(!read("components/output/LiveTransport.svelte").includes("Auto Fire"), "Auto Fire stays in Settings only")
    assert.ok(read("components/inputs/ShowButton.svelte").includes("autoFireSong("))
    assert.ok(read("components/drawer/bible/Scripture.svelte").includes("autoFireVerse("))
    assert.ok(read("components/inputs/MaterialButton.svelte").includes("pointer: e.detail > 0"), "keyboard presses are told apart from clicks")
})

test("the accident guards are wired in", () => {
    const button = read("components/inputs/ShowButton.svelte")
    assert.ok(button.includes("template: !!$editingProjectTemplate"), "no fire in the template editor")
    assert.equal(button.match(/startShow\(id\)/g)?.length, 1, "one way to fire: the re-checked one")
    assert.ok(button.includes("stillWanted("))
    const start = read("components/helpers/showActions.ts").split("export async function startShow(")[1].split("\nexport ")[0]
    assert.ok(start.indexOf("get(outLocked)") > start.indexOf("await loadShows"), "lock is checked after the load")
    const bible = read("components/drawer/bible/Scripture.svelte")
    assert.ok(!bible.includes("playWhenLoaded") && bible.includes("playRequest.take(navigationId)"))
})
