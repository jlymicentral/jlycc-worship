import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"

const read = (file) => fs.readFileSync(new URL(`../src/frontend/${file}`, import.meta.url), "utf8")

// the saved templates replace the store when they arrive: defaults added before that are lost
test("missing default templates are added only after the saved ones have loaded", () => {
    const startup = read("utils/startup.ts")
    const before = startup.slice(startup.indexOf("async function getStoredData"), startup.indexOf("getDefaultElements()", startup.indexOf("async function getStoredData")))
    for (const name of ["templates", "overlays"]) {
        assert.ok(before.includes(`"${name}"`), `does not wait for ${name}`)
        assert.match(read("IPC/responsesMain.ts"), new RegExp(`${name}\\.set\\(a\\)[\\s\\S]{0,80}"${name}"`))
    }
})
