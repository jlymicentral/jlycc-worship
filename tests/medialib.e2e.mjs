// Song rows, YouTube playlist/channel media and the media preview popup, against a BUILT app with a throw-away profile.
// Playlist links are user data, so they come from the environment, never from this file:
//   npm run build && MW_YT_LIST="<playlist or channel link>" xvfb-run -a -s "-screen 0 1920x1080x24" timeout -k 10 600 node --test tests/medialib.e2e.mjs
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
const LIST = process.env.MW_YT_LIST || ""

const P = fs.mkdtempSync(path.join(os.tmpdir(), "mw-medialib-"))
for (const dir of ["store", "home"]) fs.mkdirSync(path.join(P, dir))

test("song rows, YouTube media library, preview popup", { timeout: 540_000 }, async (t) => {
    const app = await electron.launch({ executablePath: require("electron"), cwd: ROOT, args: [".", "--no-sandbox", "--user-data-dir=" + path.join(P, "home/ud")], env: { ...process.env, HOME: path.join(P, "home"), MW_SANDBOX: P, NODE_ENV: "production", FS_MOCK_STORE_PATH: path.join(P, "store") } })
    t.after(() => app.close())
    await app.evaluate(({ dialog }) => (dialog.showMessageBox = async () => ({ response: 0 })))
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
    // first-run setup wizard: click through until it is gone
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

    await w.screenshot({ path: path.join(P, "start.png") })
    // 1. song rows: local thumbnail + author, none = title only
    for (const [title, artist] of [
        ["zz Amazing", "Test Writer"],
        ["yy Nobody", ""]
    ]) {
        await tab("songs")
        await button("\\+ New song").click()
        await w.getByLabel("Song title", { exact: true }).fill(title)
        if (artist) await w.getByLabel("Artist", { exact: true }).fill(artist)
        await w.getByLabel("Lyrics", { exact: true }).fill("[Verse]\nAmazing grace how sweet the sound")
        await w
            .locator("button:visible", { hasText: /^\s*(Save only|Save)\s*$/ })
            .first()
            .click()
        await sleep(2000)
    }
    await tab("songs")
    const row = (title) => w.locator("button.row", { has: w.getByText(title, { exact: true }) }).first()
    assert.equal(await row("zz Amazing").locator(".song-thumb").innerText(), "Z")
    assert.equal(await row("zz Amazing").locator(".sub").innerText(), "Test Writer")
    assert.equal(await row("yy Nobody").locator(".song-thumb").innerText(), "Y")
    assert.equal(await row("yy Nobody").locator(".sub").count(), 0)
    await w.screenshot({ path: path.join(P, "songs.png") })

    // put the song live so we can prove Esc in the preview leaves the output alone
    await row("zz Amazing").click()
    await sleep(1200)
    await w.locator("button.golive:visible").first().click()
    await sleep(3000)
    const out = app.windows().find((x) => x !== w)
    const liveSlides = () => out.locator(".zoomed > .slide").count()
    assert.ok((await liveSlides()) > 0, "song is live")

    if (!LIST) return t.diagnostic("MW_YT_LIST not set: skipped YouTube playlist steps")

    // 2. add playlist / channel, then re-add adds 0
    await tab("media")
    await w.locator("[data-media-sub=online]").click()
    await sleep(800)
    await button("YouTube").click()
    await sleep(800)
    const allCount = () => w.locator(".gridgap .card").count()
    const addList = async () => {
        await w
            .locator("button:visible", { hasText: /Add playlist \/ channel/ })
            .first()
            .click()
        await w.getByPlaceholder(/playlist\?list=/).fill(LIST)
        await button("Add videos").click()
        await w.locator(".popup [role=status], .popup [role=alert]").or(w.locator(".toast")).first().waitFor({ timeout: 120000 })
        await sleep(1500)
    }
    const before = await allCount()
    await addList()
    const afterFirst = await allCount()
    t.diagnostic(`added ${afterFirst - before} (library ${before} -> ${afterFirst})`)
    assert.ok(afterFirst - before > 0, "playlist adds videos")
    assert.ok((await w.locator(".categories button").count()) > 2, "category filters shown")
    await w.screenshot({ path: path.join(P, "media.png") })

    // move the first card to Space, then re-add: 0 added and the move stays
    const spaceCount = async () =>
        Number(
            (await w
                .locator(".categories button", { hasText: /^Space/ })
                .locator("b")
                .innerText()
                .catch(() => "0")) || 0
        )
    const spaceBefore = await spaceCount()
    const firstCard = w.locator(".gridgap .card").first()
    await firstCard.click({ button: "right" })
    await w.locator(".contextMenu, #contextMenu").getByText("Move to category").hover()
    await sleep(500)
    await w.locator(".submenu").getByText("Space", { exact: true }).click()
    await sleep(800)
    assert.equal(await spaceCount(), spaceBefore + 1, "moved item counted in Space")

    await addList()
    const status = await w.locator(".popup [role=status]").innerText()
    assert.match(status, /^0 added/)
    await w.keyboard.press("Escape")
    await sleep(800)
    assert.equal(await allCount(), afterFirst, "re-add adds 0")
    assert.equal(await spaceCount(), spaceBefore + 1, "moved category kept after re-add")

    // persisted to the store
    await w.keyboard.press("Control+s")
    await sleep(3000)
    const saved = Object.values(JSON.parse(fs.readFileSync(path.join(P, "store/settings_synced.json"), "utf8")).playerVideos || {})
    assert.equal(saved.filter((v) => v.type === "youtube").length, afterFirst)
    assert.equal(saved.filter((v) => v.category === "Space").length, 1)

    // 3. preview popup: overlay above the app, Esc closes it even after clicking the player, live output untouched
    await w.locator(".categories button").first().click()
    await w.locator(".gridgap .card").nth(1).click()
    const overlay = w.locator("[data-testid=media-preview-overlay]")
    await overlay.waitFor({ timeout: 10000 })
    assert.equal(await overlay.evaluate((e) => !!e.closest(".popup") && !e.closest(".drawer")), true, "preview is a popup, not inside the drawer")
    await sleep(4000)
    await overlay.click({ position: { x: 200, y: 150 } })
    await sleep(1000)
    await w.screenshot({ path: path.join(P, "preview.png") })
    await w.keyboard.press("Escape")
    await sleep(800)
    assert.equal(await overlay.count(), 0, "Esc closes the preview")
    assert.ok((await liveSlides()) > 0, "live output not cleared by Esc")

    // 4. YouTube "Use as looping background": muted, behind the lyrics, restarts after it ends
    await w.locator(".gridgap .card").nth(1).click()
    await overlay.waitFor({ timeout: 10000 })
    await button("Use as looping background").click()
    await sleep(800)
    assert.equal(await overlay.count(), 0, "popup closes after choosing the background")
    await out.locator("iframe[src*='youtube']").first().waitFor({ timeout: 20000 })
    t.diagnostic(`output iframes: ${JSON.stringify(await out.evaluate(() => [...document.querySelectorAll("iframe")].map((f) => f.src.slice(0, 60))))}`)
    assert.ok((await liveSlides()) > 0, "lyrics stay on screen over the video")
    assert.match(await out.locator(".zoomed > .slide").first().innerText(), /Amazing grace/)
    // drive the <video> inside the YouTube frame: jump near the end, then watch it start again
    await sleep(6000)
    const ytFrame = out.frames().find((f) => f.url().includes("youtube.com/embed"))
    const vid = () => ytFrame.evaluate(() => (({ currentTime, duration, muted, paused }) => ({ currentTime, duration, muted, paused }))(document.querySelector("video") || {}))
    const state = ytFrame ? await vid().catch(() => ({})) : {}
    if (!(state.duration > 0) || state.paused) t.diagnostic(`NOT TESTED: YouTube did not play in this environment (${JSON.stringify(state)})`)
    else {
        assert.equal(state.muted, true, "background is muted")
        // seek the app's own clock (the output follows it) with the output media slider, near the end
        await w.locator('.clear button[data-title="Background"]').first().click()
        await sleep(1000)
        const sliders = w.locator(".video-slider-wrap input[type=range]")
        t.diagnostic(`video sliders: ${await sliders.count()}`)
        await sliders.first().evaluate((el) => {
            el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))
            el.value = String(Number(el.max) - 3)
            el.dispatchEvent(new Event("input", { bubbles: true }))
            el.dispatchEvent(new Event("change", { bubbles: true }))
        })
        const seen = []
        for (let i = 0; i < 30; i++) (seen.push((await vid()).currentTime), await sleep(500))
        const nearEnd = seen.findIndex((x) => x >= state.duration - 3)
        t.diagnostic(`duration ${state.duration}, times ${seen.map((x) => x.toFixed(1)).join(" ")}`)
        assert.ok(nearEnd >= 0, "video reached its end")
        assert.ok(
            seen.slice(nearEnd).some((x) => x < 5),
            "video restarted from the start after ending"
        )
        assert.ok((await liveSlides()) > 0, "lyrics still on screen after the loop")
    }
    await w.screenshot({ path: path.join(P, "background.png"), timeout: 30000 }).catch(() => {})
    await out.screenshot({ path: path.join(P, "output.png"), timeout: 30000 }).catch(() => {})

    // 5. Vimeo double-click opens in the main view, not the YouTube popup
    await button("Vimeo").click()
    await sleep(800)
    const vimeoCard = w.locator(".gridgap .card").first()
    await vimeoCard.dblclick()
    await sleep(1200)
    assert.equal(await overlay.count(), 0, "no media popup for Vimeo")
    assert.equal(await w.locator(".popup").count(), 0)
    t.diagnostic(`screenshots in ${P}`)
})
