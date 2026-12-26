import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"

const read = (p) => readFileSync(p, "utf8")
const sources = (dir) =>
    readdirSync(dir, { recursive: true })
        .filter((f) => /\.(ts|svelte)$/.test(f))
        .map((f) => read(join(dir, f)))
        .join("\n")

const host = read("src/electron/webRemote.ts")
const list = (page) => {
    const block = host.slice(host.indexOf(`    ${page}: new Set(`), host.indexOf("\n    ", host.indexOf(`    ${page}: new Set(`) + 10 + (page === "remote" ? 400 : 0)) + 2000)
    return new Set((block.match(/[A-Za-z_:]+/g) || []).flatMap((a) => [a, `API:${a}`]))
}

for (const page of ["remote", "stage"]) {
    test(`every command of the ${page} page is allowed on the web, video frames aside`, () => {
        const sent = [...sources(`src/server/${page}`).matchAll(/(?:send|clear|awaitRequest)\("([A-Z_]+|API:[a-z_]+)"/g)].map((m) => m[1])
        const missing = [...new Set(sent)].filter((c) => !c.startsWith("STREAM_") && !["REMOTE", "CONTROLLER"].includes(c) && !list(page).has(c))
        assert.ok(sent.length)
        assert.deepEqual(missing, [])
    })
}

test("dangerous commands are not on the list", () => {
    const allowed = host.slice(host.indexOf("export const ALLOWED"), host.indexOf("interface Phone"))
    for (const name of ["send_rest_command", "close", "delete_show", "STREAM_SUBSCRIBE"]) assert.ok(allowed && !new RegExp(`[ "]${name}[ "]`).test(allowed), name)
})

test("web access is off until switched on, with a new room, secret and PIN", () => {
    assert.match(host, /const links: \{ \[page in WebPage\]\?: Link \} = \{\}/)
    assert.match(host, /hostKey = random\(32\)[\s\S]*secret: random\(18\), pin: String\(randomInt\(1000000\)\)/)
    assert.match(read("src/electron/utils/close.ts"), /stopWebRemote\(\)/)
})

test("every connect popup offers Web and Local network, and the local links are unchanged", () => {
    const connect = read("src/frontend/components/main/popups/Connect.svelte")
    assert.match(connect, /Local network \(works without internet\)[\s\S]*<WebLink \{id\} \/>/)
    assert.match(connect, /url = `http:\/\/\$\{useHostname \? hostname : ip\}:\$\{port\}`/)
    const views = read("src/frontend/components/main/popups/Views.svelte")
    assert.match(views, /Local network[\s\S]*<WebLink /)
    assert.match(read("src/frontend/components/settings/tabs/Connection.svelte"), /\{item\.label\} on the web/)
    assert.match(read("src/frontend/components/output/LiveShareButton.svelte"), /Web link[\s\S]*Local network: Stage view/)
})
