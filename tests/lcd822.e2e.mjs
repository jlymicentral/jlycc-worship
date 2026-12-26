// Screen size in the OUTPUT window, against a BUILT app with a throw-away profile:
//   npm run build && xvfb-run -a -s "-screen 0 1920x1080x24" node --test tests/lcd822.e2e.mjs
import assert from "node:assert/strict"
import fs from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const require = createRequire(path.join(ROOT, "package.json"))
const { _electron: electron } = require("playwright")
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const P = fs.mkdtempSync(path.join(os.tmpdir(), "mw-lcd-"))
for (const dir of ["store", "home"]) fs.mkdirSync(path.join(P, dir))
const synced = path.join(P, "store/settings_synced.json")

// opens the app, puts a song on screen and returns [slide box in the output window, saved output bounds]
async function goLive(fresh) {
    const app = await electron.launch({ executablePath: require("electron"), cwd: ROOT, args: [".", "--no-sandbox", "--user-data-dir=" + path.join(P, "home/ud")], env: { ...process.env, HOME: path.join(P, "home"), MW_SANDBOX: P, NODE_ENV: "production", FS_MOCK_STORE_PATH: path.join(P, "store") } })
    await app.evaluate(({ dialog }) => (dialog.showMessageBox = async () => ({ response: 0 })))
    let w
    for (let i = 0; i < 60 && !w; i++) (await sleep(500), (w = app.windows().find((x) => x.url().includes("index.html"))))
    w.setDefaultTimeout(10000)
    await w.locator(".top").first().waitFor({ timeout: 60000 })
    await sleep(3000)
    const button = (label) => w.locator("button:visible", { hasText: new RegExp("^\\s*" + label + "\\s*$") }).first()
    const songs = async () => (await w.locator("nav button[data-tab='songs']").click(), sleep(1200))
    if (fresh) {
        await w
            .getByText("Get started!")
            .click()
            .catch(() => {})
        await sleep(2000)
        await w
            .locator("#guideButtons")
            .getByText("Skip")
            .click({ timeout: 3000 })
            .catch(() => {})
        await w
            .locator(".popup button", { hasText: /^\s*No\s*$/ })
            .click({ timeout: 3000 })
            .catch(() => {})
        await button("New").click()
        await sleep(2000)
        await songs()
        await button("\\+ New song").click()
        await w.getByPlaceholder("Song title").fill("zz Amazing")
        await w.getByPlaceholder(/Paste lyrics/).fill("[Verse]\nAmazing grace how sweet the sound")
        await button("\\+ Create Song").click()
        await sleep(2000)
    }
    await songs()
    await w.getByText("zz Amazing", { exact: true }).first().click()
    await sleep(1200)
    await w.locator("button.golive:visible").first().click()
    await sleep(3000)
    const out = app.windows().find((x) => x !== w)
    const box = await out
        .locator(".zoomed > .slide")
        .first()
        .evaluate((e) => [Math.round(e.getBoundingClientRect().width), Math.round(e.getBoundingClientRect().height)])
    await w.keyboard.press("Control+s")
    await sleep(3000)
    await app.close()
    return [box, Object.values(JSON.parse(fs.readFileSync(path.join(P, "store/settings.json"), "utf8")).outputs)[0].bounds]
}

test("a fresh profile puts 1920x822 on screen", async () => {
    const [box, bounds] = await goLive(true)
    assert.deepEqual(box, [1920, 822])
    assert.equal(bounds.height, 822)
})

test("a size the user chose is kept", async () => {
    fs.writeFileSync(synced, JSON.stringify({ ...JSON.parse(fs.readFileSync(synced, "utf8")), styles: { default: { name: "Default", aspectRatio: { width: 4, height: 3 } } } }))
    const [box] = await goLive(false)
    assert.equal(Math.round((box[0] / box[1]) * 100), 133)
})
