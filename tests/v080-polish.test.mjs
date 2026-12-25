import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"

const read = (file) => fs.readFileSync(new URL("../src/frontend/" + file, import.meta.url), "utf8")

test("one Go Live and one live preview on Show and Songs, secondary settings folded", () => {
    assert.ok(!read("components/show/Show.svelte").includes("Preview Output"), "no second preview under the slides")
    assert.ok(read("MainLayout.svelte").includes("<LiveTransport goLive={!songsTab} />"), "Songs keeps only its header Go Live")
    assert.ok(read("components/output/ShowActions.svelte").includes("!hidePlay"), "no second start button beside previous/next")
    assert.ok(read("components/songs/Inspector.svelte").includes("<details"), "settings are folded")
    assert.ok(read("components/output/preview/Preview.svelte").includes("aria-expanded={liveListOpen}"), "live slide list is folded")
})
