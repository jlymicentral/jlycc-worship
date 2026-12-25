import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"

const read = (file) => fs.readFileSync(new URL("../src/frontend/" + file, import.meta.url), "utf8")

test("side by side, the right panel has two columns: live controls and tools", () => {
    const layout = read("MainLayout.svelte")
    const live = layout.match(/<div class="live">([\s\S]*?)\n {16}<\/div>/)?.[1] || ""
    for (const part of ["<Preview />", "<SlidePreview />", "<LiveTransport"]) assert.ok(live.includes(part), part + " belongs to the live column")
    assert.ok(/\.live \{\s*display: contents;/.test(layout), "no extra box in the one-column layout")
    assert.ok(/\.right\.row \.live \{[^}]*flex-direction: column;/.test(layout))
    assert.ok(/\.right\.row :global\(\.border\) \{[^}]*position: relative;/.test(layout), "floating tool buttons stay inside the tools column")
    assert.ok(read("components/output/LiveTransport.svelte").includes("auto-fit"), "buttons wrap to two rows instead of squeezing")
})
