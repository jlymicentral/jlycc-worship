import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"

const read = (file) => fs.readFileSync(new URL("../src/frontend/" + file, import.meta.url), "utf8")

test("Open programme loads the list once per opening, also when it comes back empty", () => {
    const modal = read("components/show/OpenProgrammeModal.svelte")
    assert.ok(!modal.includes("!programmes.length && !error"), "an empty list must not trigger another load")
    assert.ok(/\$: if \(!open\) hasLoaded = false\s+else if \(!hasLoaded\) void refresh\(\)/.test(modal))
})

test("Open Settings lands on the Share page, where the device key is", () => {
    assert.ok(read("components/show/OpenProgrammeModal.svelte").includes('settingsTab.set("share")'))
    assert.ok(read("components/settings/Settings.svelte").includes('tab === "share") activeRail = "share"'))
})
