// Cloud Library popup (Songs | Backgrounds) against a BUILT app, throw-away profile, Google Drive mocked in the main process:
//   npm run build && xvfb-run -a -s "-screen 0 1920x1080x24" timeout -k 10 600 node --test tests/cloudlib.e2e.mjs
// Screenshots go to MW_SHOTS (default: the temp profile folder).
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

const P = fs.mkdtempSync(path.join(os.tmpdir(), "mw-cloudlib-"))
for (const dir of ["store", "home"]) fs.mkdirSync(path.join(P, dir))
const SHOTS = process.env.MW_SHOTS || P
fs.mkdirSync(SHOTS, { recursive: true })

const FOLDER = "FOLDERFOLDERFOLDER0001"
const ROWS = 2500

test("Cloud Library: songs with chords column, backgrounds, Esc", { timeout: 540_000 }, async (t) => {
    const app = await electron.launch({ executablePath: require("electron"), cwd: ROOT, args: [".", "--no-sandbox", "--user-data-dir=" + path.join(P, "home/ud")], env: { ...process.env, HOME: path.join(P, "home"), MW_SANDBOX: P, NODE_ENV: "production", FS_MOCK_STORE_PATH: path.join(P, "store") } })
    t.after(() => app.close())
    await app.evaluate(({ dialog }) => (dialog.showMessageBox = async () => ({ response: 0 })))
    // mocked public Drive folder: 2500 songs + catalog.json (song 0 chords, song 1 none, song 2+ alternate, last 10 not in the catalog)
    await app.evaluate(
        ({}, { FOLDER, ROWS }) => {
            const id = (i) => "SONG" + String(i).padStart(16, "0")
            const name = (i) => (i === 0 ? "Amazing Grace" : i === 1 ? "Be Thou My Vision" : `Cloud Song ${String(i).padStart(4, "0")}`)
            const html = Array.from({ length: ROWS }, (_, i) => `<div class="flip-entry" id="entry-${id(i)}"><div class="flip-entry-title">${name(i)}.show</div></div>`).join("") + `<div class="flip-entry" id="entry-CATALOGCATALOGCATA01"><div class="flip-entry-title">catalog.json</div></div>`
            const catalog = JSON.stringify(Array.from({ length: ROWS - 10 }, (_, i) => ({ id: id(i), title: name(i), author: i === 0 ? "John Newton" : i === 1 ? "Dallan Forgaill" : `Writer ${i % 40}`, chords: i === 0 ? true : i === 1 ? false : i % 2 === 0 })))
            const show = (title, chords) =>
                JSON.stringify({
                    name: title,
                    settings: { activeLayout: "l", template: "mwSong" },
                    meta: { title, author: "John Newton" },
                    slides: {
                        a: {
                            group: "Verse 1",
                            items: [
                                {
                                    type: "text",
                                    lines: [
                                        {
                                            align: "",
                                            text: [{ value: "Amazing grace how sweet the sound", style: "" }],
                                            ...(chords
                                                ? {
                                                      chords: [
                                                          { id: "c1", pos: 0, key: "G" },
                                                          { id: "c2", pos: 8, key: "C" },
                                                          { id: "c3", pos: 24, key: "G" }
                                                      ]
                                                  }
                                                : {})
                                        },
                                        { align: "", text: [{ value: "That saved a wretch like me", style: "" }] }
                                    ]
                                }
                            ]
                        }
                    },
                    layouts: { l: { name: "Default", slides: [{ id: "a" }] } }
                })
            globalThis.__driveCalls = []
            globalThis.fetch = async (url) => {
                url = String(url)
                globalThis.__driveCalls.push(url)
                if (url.includes("embeddedfolderview")) return new Response(html, { status: 200, headers: { "content-type": "text/html" } })
                if (url.includes("CATALOGCATALOGCATA01")) return new Response(catalog, { status: 200, headers: { "content-type": "application/json" } })
                const m = url.match(/id=(SONG\d+)/)
                if (m) {
                    const i = Number(m[1].slice(4))
                    return new Response(show(name(i), i !== 1), { status: 200, headers: { "content-type": "application/octet-stream" } })
                }
                return new Response("offline in test", { status: 503 })
            }
        },
        { FOLDER, ROWS }
    )

    let w
    for (let i = 0; i < 60 && !w; i++) (await sleep(500), (w = app.windows().find((x) => x.url().includes("index.html"))))
    w.setDefaultTimeout(15000)
    await w.locator(".top").first().waitFor({ timeout: 60000 })
    await sleep(3000)
    const button = (label) => w.locator("button:visible", { hasText: new RegExp("^\\s*" + label + "\\s*$") }).first()
    const tab = async (id) => (await w.locator(`[data-lib-tab='${id}']`).click(), sleep(1200))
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
    for (let i = 0; i < 10 && (await w.locator(".popup").count()); i++) {
        await w
            .locator(".popup button:visible", { hasText: /^\s*(Next|Skip|Finish|Done|Start|Get started!?)\s*$/ })
            .last()
            .click({ timeout: 3000 })
            .catch(() => {})
        await sleep(700)
    }
    await w
        .locator("#guideButtons")
        .getByText("Skip")
        .click({ timeout: 5000 })
        .catch(() => {})
    await sleep(1000)
    await button("New")
        .click({ timeout: 5000 })
        .catch(() => {})
    await sleep(2000)
    const popup = w.locator("[data-testid='cloud-library']")

    // 1. Songs tab: no folder = connect row in the popup, not an empty list
    await tab("songs")
    await w.locator("[data-testid='open-cloud-library']").click()
    await popup.waitFor()
    await popup.locator("[data-testid='connect-song-folder']").waitFor()
    await w.screenshot({ path: path.join(SHOTS, "cloudlib-songs-connect.png") })
    await popup.getByLabel("Google Drive folder link").fill(`https://drive.google.com/drive/folders/${FOLDER}`)
    await popup.locator("button", { hasText: "Connect folder" }).click()
    const rows = popup.locator("[data-testid='cloud-song-row']")
    await rows.first().waitFor()
    await popup.getByText(`${ROWS} / ${ROWS} songs`).waitFor()
    // 2500 rows listed, only a slice rendered
    assert.ok((await rows.count()) <= 200, "renders a slice")
    const first = rows.filter({ hasText: "Amazing Grace" })
    assert.equal(await first.locator("[aria-label='Has chords']").count(), 1)
    assert.match(await first.innerText(), /John Newton/)
    assert.equal(await rows.filter({ hasText: "Be Thou My Vision" }).locator("[aria-label='No chords']").count(), 1)

    // unknown chords (not in catalog) = dash
    await popup.getByLabel("Search Cloud Library").fill("Cloud Song 2495")
    await popup.getByText(`1 / ${ROWS} songs`).waitFor()
    assert.equal(await rows.first().locator("[aria-label='Chords unknown']").count(), 1)
    // filters
    await popup.getByLabel("Search Cloud Library").fill("")
    await popup.locator("[data-cloud-filter='chords']").click()
    await popup.getByText(`${Math.floor((ROWS - 10 - 2) / 2) + 1} / ${ROWS} songs`).waitFor()
    await popup.locator("[data-cloud-filter='all']").click()
    // scroll loads more without freezing
    const t0 = Date.now()
    for (let i = 0; i < 5; i++) (await popup.locator(".rows").evaluate((el) => (el.scrollTop = el.scrollHeight)), await sleep(150))
    assert.ok((await rows.count()) > 100, "more rows after scroll")
    assert.ok(Date.now() - t0 < 5000, "responsive")
    await popup.locator(".rows").evaluate((el) => (el.scrollTop = 0))

    // row click = preview with chords, before download
    await first.click()
    const preview = popup.locator("[data-testid='online-song-preview']")
    await preview.getByText("Amazing grace how sweet the sound").waitFor()
    assert.match(await preview.locator(".chord-line").first().innerText(), /^G\s+C\s+G$/)
    await w.screenshot({ path: path.join(SHOTS, "cloudlib-songs.png") })

    // download one: then "on this computer"; one at a time
    await first.locator("[data-testid='cloud-download-btn']").click()
    await first.locator("[data-testid='local-saved-badge']").waitFor({ timeout: 30000 })
    await popup.locator("[data-cloud-filter='missing']").click()
    await popup.getByText(`${ROWS - 1} / ${ROWS} songs`).waitFor()
    await popup.locator("[data-cloud-filter='all']").click()
    assert.equal(await popup.locator("button", { hasText: /Download all/ }).count(), 0, "no bulk download")

    // 2. Backgrounds tab
    await popup.locator("[data-cloud-tab='backgrounds']").click()
    const bg = popup.locator("[data-testid='default-backgrounds'] figure")
    await bg.first().waitFor()
    assert.ok((await bg.count()) >= 300, "manifest backgrounds listed")
    assert.match(await bg.first().innerText(), /MB · Not downloaded/)
    const nature = popup.locator("[data-bg-category='Nature']")
    const natureCount = Number((await nature.innerText()).match(/\((\d+)\)/)[1])
    await nature.click()
    await sleep(300)
    assert.equal(await bg.count(), natureCount)
    await w.screenshot({ path: path.join(SHOTS, "cloudlib-backgrounds.png") })

    // 3. Esc closes the popup from the search box, does not clear output
    await popup.getByLabel("Search Cloud Library").focus()
    await w.keyboard.press("Escape")
    await popup.waitFor({ state: "detached" })

    // 4. Songs tab lists only this computer; the downloaded song is there
    await tab("songs")
    const list = w.locator(".songs .list")
    await list.getByText("Amazing Grace").waitFor()
    assert.equal(await list.locator("[data-testid='cloud-song-row']").count(), 0, "no cloud rows in Songs")
    // no result = Search in Cloud Library, prefilled
    await w.getByLabel("Search songs", { exact: true }).fill("Cloud Song 0007")
    await w.locator("[data-testid='search-cloud-library']").click()
    await popup.waitFor()
    assert.equal(await popup.getByLabel("Search Cloud Library").inputValue(), "Cloud Song 0007")
    await popup.getByText(`1 / ${ROWS} songs`).waitFor()
    await w.screenshot({ path: path.join(SHOTS, "cloudlib-search.png") })
    await w.locator(".popup-close").first().click()
    await popup.waitFor({ state: "detached" })

    // 5. Media tab: no downloadable backgrounds grid; button opens Backgrounds
    await tab("media")
    assert.equal(await w.locator("[data-testid='default-backgrounds']").count(), 0, "Media lists only this computer")
    await w.locator("[data-testid='open-cloud-library']").click()
    await popup.locator("[data-cloud-tab='backgrounds'][aria-selected='true']").waitFor()
    await w.keyboard.press("Escape")
    await popup.waitFor({ state: "detached" })

    const calls = await app.evaluate(() => globalThis.__driveCalls)
    assert.ok(
        calls.every((u) => /^https:\/\/drive\.(google|usercontent\.google)\.com\//.test(u)),
        "only Drive reads"
    )
})
