import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"

const read = (file) => fs.readFileSync(new URL("../src/frontend/" + file, import.meta.url), "utf8")

test("side by side, Preview and Live monitors sit in equal columns above the library dock", () => {
    const layout = read("MainLayout.svelte")
    assert.ok(layout.includes("grid-template-columns: 1fr 1fr;"), "Preview and Live sit side by side")
    assert.ok(layout.includes("<Show />") && layout.includes("<Preview />"), "Preview and Live reuse Show and Preview")
    assert.ok(/\.live \{\s*display: contents;/.test(layout), "no extra box in non-service pages")
    assert.ok(read("components/main/Top.svelte").includes("top-transport"), "top transport bar holds LIVE/BLACK/CLEAR/LOGO")
})
