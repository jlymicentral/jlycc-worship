import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"

const read = (file) => fs.readFileSync(new URL("../src/frontend/" + file, import.meta.url), "utf8")

test("Auto Fire has one switch, on by default, and is used by the lineup and the Bible", () => {
    assert.ok(read("components/settings/tabs/General.svelte").includes('checked={autoFireEnabled($special)} defaultValue={true} on:change={(e) => updateSpecial(e.detail, "autoFire", true)}'))
    assert.ok(read("components/inputs/ShowButton.svelte").includes("autoFireSong("))
    assert.ok(read("components/drawer/bible/Scripture.svelte").includes("autoFireVerse("))
    assert.ok(read("components/inputs/MaterialButton.svelte").includes("pointer: e.detail > 0"), "keyboard presses are told apart from clicks")
})
