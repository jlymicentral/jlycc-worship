import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"

const read = (file) => fs.readFileSync(new URL("../src/frontend/" + file, import.meta.url), "utf8")

test("one Go Live and side-by-side Preview + Live on Service view", () => {
    assert.ok(!read("components/show/Show.svelte").includes("Preview Output"), "no second preview under the slides")
    assert.ok(read("components/main/Top.svelte").includes("handleGoLive"), "single Go Live transport in top bar")
    assert.ok(read("components/output/ShowActions.svelte").includes("!hidePlay"), "no second start button beside previous/next")
    assert.ok(read("components/songs/Inspector.svelte").includes("<details"), "settings are folded")
    assert.ok(read("components/output/preview/Preview.svelte").includes("aria-expanded={liveListOpen}"), "live slide list is folded")
})

test("Preview and Live sit side by side above the bottom library dock", () => {
    const layout = read("MainLayout.svelte")
    assert.ok(layout.includes('data-testid="preview-monitor-card"') && layout.includes('data-testid="live-monitor-card"'), "side-by-side Preview and Live cards")
    assert.ok(layout.includes("<ServiceLibraryDock />"), "bottom library dock present")
    assert.ok(read("components/show/Show.svelte").includes("slide: $previewSlide ?? 0"), "Edit opens on the previewed slide")
})
