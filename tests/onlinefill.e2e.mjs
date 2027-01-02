// A saved online video plays from disk and fills the projector output (cover, no black bars), against a BUILT app with a throw-away profile.
//   npm run build && xvfb-run -a -s "-screen 0 1920x1080x24" timeout -k 10 300 node --test tests/onlinefill.e2e.mjs   (needs ffmpeg to make the clip)
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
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

const P = fs.mkdtempSync(path.join(os.tmpdir(), "mw-onlinefill-"))
for (const dir of ["store", "home"]) fs.mkdirSync(path.join(P, dir))

// a 4:3 clip: on a 16:9 screen anything but "cover" shows bars
const CLIP = path.join(P, "clip.mp4")
execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=640x480:rate=25:duration=20", "-c:v", "libx264", "-pix_fmt", "yuv420p", CLIP])
const entry = (name, extra) => ({ name, type: "youtube", id: "aqz-KE-bpKQ", ...extra })
fs.writeFileSync(path.join(P, "store/projects.json"), JSON.stringify({ projects: { p1: { name: "Test line-up", parent: "/", created: 1, shows: [{ id: "item", type: "player", name: "E project item" }] } }, folders: {}, projectTemplates: {} }))
fs.writeFileSync(path.join(P, "store/settings_synced.json"), JSON.stringify({ playerVideos: { saved: entry("A saved clip", { localPath: CLIP }), online: entry("B online only"), third: entry("C a very long video title that has to be cut off in the list", { id: "M7lc1UVf-VE" }), live: { name: "D live vimeo", type: "vimeo", id: "76979871" }, item: entry("E project item", { id: "jNQXAC9IVRw" }), stale: entry("F file gone", { id: "ScMzIvxBSi4", localPath: path.join(P, "gone.mp4") }) } }))

test("saved online video fills the output", { timeout: 240_000 }, async (t) => {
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

    await tab("media")
    await w.locator("[data-media-sub=online]").click()
    await sleep(800)
    await button("YouTube").click()
    await sleep(1500)
    const save = w.locator("[data-testid=save-offline]")
    assert.deepEqual(await save.evaluateAll((all) => all.map((b) => b.title.split(" ")[0])), ["Saved", "Download", "Download", "Download", "Download"])
    await w.screenshot({ path: path.join(P, "library.png") })
    await w.locator(".gridgap .card").first().click()
    await w.locator("[data-testid=media-preview-overlay] video").waitFor()
    await button("Use as looping background").click()
    const video = out.locator(".box video")
    await video.waitFor()
    await sleep(3000)
    const shown = await video.evaluate((v) => ({ fit: getComputedStyle(v).objectFit, time: v.currentTime, box: [v.clientWidth, v.clientHeight], window: [innerWidth, innerHeight] }))
    t.diagnostic(JSON.stringify(shown))
    assert.equal(shown.fit, "cover")
    assert.ok(shown.time > 0, "the local copy plays")
    // page.screenshot hangs on the output window, so capture from the main process
    const shots = await app.evaluate(({ BrowserWindow }) => Promise.all(BrowserWindow.getAllWindows().map(async (win) => (await win.webContents.capturePage()).toPNG().toString("base64"))))
    shots.forEach((png, i) => fs.writeFileSync(path.join(P, `window${i}.png`), png, "base64"))
    assert.deepEqual(await out.evaluate(() => [...document.querySelectorAll("iframe")].map((f) => f.src.slice(0, 80)).filter((src) => /youtube|vimeo/.test(src))), [], "no online player")

    // 2. preview popup of a video that is not saved: Download, then the same button uses the local file
    await w.locator(".gridgap .card").nth(1).click()
    const popup = w.locator("[data-testid=media-preview-overlay]")
    await popup.waitFor()
    await button("Download").waitFor()
    assert.equal(await button("Use as looping background").count(), 0)
    await sleep(3000)
    await w.screenshot({ path: path.join(P, "popup-download.png") })
    // put the file where the app saves it, so the real save code answers without the internet
    const documents = await app.evaluate(({ app }) => app.getPath("documents"))
    assert.ok(documents.startsWith(P), "never write outside the throw-away profile: " + documents)
    const saved = path.join(documents, "My Worship/Online/videos/youtube-aqz-KE-bpKQ.mp4")
    fs.mkdirSync(path.dirname(saved), { recursive: true })
    fs.copyFileSync(CLIP, saved)
    await button("Download").click()
    await button("Use as looping background").waitFor()
    assert.match(await popup.locator("video").getAttribute("src"), /youtube-aqz-KE-bpKQ\.mp4/)
    await sleep(2000)
    await w.screenshot({ path: path.join(P, "popup-saved.png") })
    await button("Use as looping background").click()
    await out.locator(".box video[src*='youtube-aqz-KE-bpKQ']").waitFor()
    assert.deepEqual(await save.evaluateAll((all) => all.map((b) => b.title.split(" ")[0])), ["Saved", "Saved", "Download", "Download", "Download"])
    await w.screenshot({ path: path.join(P, "library-saved.png") })

    // 3. top-bar download status; the download itself is answered by the test, the internet is not used
    await app.evaluate(({ ipcMain }) => {
        const original = ipcMain.listeners("MAIN")
        ipcMain.removeAllListeners("MAIN")
        ipcMain.on("MAIN", (event, msg, listenerId) => {
            if (msg.channel === "ONLINE_VIDEO_SAVE") global.held = { event, listenerId }
            else original.forEach((f) => f(event, msg, listenerId))
        })
    })
    const progress = (percent) => app.evaluate((_, percent) => global.held.event.sender.send("MAIN", { channel: "MEDIA_DOWNLOAD_PROGRESS", data: { url: "youtube-M7lc1UVf-VE", name: "Saving video", progress: percent, total: 100, status: "downloading" } }), percent)
    const answer = (data) => app.evaluate((_, data) => global.held.event.sender.send("MAIN", { channel: "ONLINE_VIDEO_SAVE", data }, global.held.listenerId), data)
    const icon = w.locator("[data-testid=downloads-button]")
    const list = w.locator("[data-testid=downloads-list]")
    const fits = () => w.evaluate(() => [...document.querySelectorAll("header.top")].every((h) => h.scrollWidth <= h.clientWidth))
    const liveBefore = await liveSlides()

    await save.nth(2).click()
    await progress(42)
    await w.locator("[data-testid=downloads-button][aria-label='Downloads: 21%'], [data-testid=downloads-button][aria-label='Downloads: 42%']").waitFor()
    await tab("songs")
    assert.ok(await icon.isVisible(), "visible from another tab")
    assert.equal(await w.getByText("Saving video").count(), 0, "no floating progress box")
    await w.screenshot({ path: path.join(P, "downloading.png") })
    await icon.click()
    assert.match(await list.innerText(), /42%/)
    await w.screenshot({ path: path.join(P, "list-downloading.png") })

    await answer({ error: "YouTube asked for a bot check on this network, so the video was not saved. It still plays online." })
    await list.getByText("Retry").waitFor()
    assert.match(await list.innerText(), /bot check/)
    await w.screenshot({ path: path.join(P, "list-failed.png") })
    await list.getByText("Retry").click()
    await progress(80)
    await answer({ path: CLIP })
    await list.getByRole("img", { name: "Done" }).last().waitFor()
    await w.screenshot({ path: path.join(P, "list-done.png") })
    await w.keyboard.press("Escape")
    assert.equal(await list.count(), 0)
    assert.equal(await liveSlides(), liveBefore, "Escape in the list leaves the output alone")

    // narrow laptop: the top bar still fits
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((win) => win.webContents.getURL().includes("index.html") && (win.unmaximize(), win.setSize(1280, 720))))
    await sleep(1500)
    await w.screenshot({ path: path.join(P, "narrow.png") })
    assert.ok(await fits(), "top bar fits 1280px")
    await w.screenshot({ path: path.join(P, "narrow.png") })

    // 4. a download that finishes while its video is on screen must not swap the player
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((win) => win.webContents.getURL().includes("index.html") && win.setSize(1920, 1080)))
    await tab("media")
    await w.locator("[data-media-sub=online]").click()
    await button("Vimeo").click()
    await sleep(1500)
    await w.locator(".gridgap .card").first().click()
    const frame = out.locator(".box iframe[src*='vimeo']")
    await frame.waitFor()
    await sleep(3000)
    await save.first().click()
    await sleep(1000)
    await answer({ path: CLIP })
    await w.locator("[data-testid=save-offline].saved").waitFor()
    await sleep(3000)
    assert.equal(await frame.count(), 1, "the live online player stays")
    assert.equal(await out.locator(".box video").count(), 0, "no swap to the local file")
    // the next start uses the saved copy
    await w.locator(".gridgap .card").first().click()
    await frame.waitFor({ state: "detached" })
    await w.locator(".gridgap .card").first().click()
    await out.locator(".box video").waitFor()

    // 5. not downloaded (or its file is gone) = never behind the lyrics; full screen takes the lyrics off
    const online = out.locator(".box iframe[src*='youtube']")
    const api = (data) => app.evaluate((_, data) => global.held.event.sender.send("MAIN", { channel: "API_TRIGGER2", data }), data)
    const lyrics = () => out.getByText("Amazing grace", { exact: false }).count()
    const lyricsLive = async () => {
        await api({ action: "clear_all" })
        await sleep(1500)
        await tab("songs")
        await row("zz Amazing").click()
        await sleep(1200)
        await w.locator("button.golive:visible").first().click()
        await sleep(2500)
        assert.ok((await lyrics()) > 0, "lyrics are live")
    }
    await lyricsLive()
    for (const id of ["item", "stale"]) {
        await api({ action: "play_media", path: id, data: { type: "player" } })
        await sleep(2500)
        assert.equal(await online.count(), 0, "play_media stays blocked: " + id)
        assert.ok((await lyrics()) > 0, "lyrics stay")
    }
    await w.getByText("Test line-up").first().click()
    const item = w.getByText("E project item").first()
    await item.waitFor()
    for (const start of [() => api({ action: "name_start_project_item", value: "E project item" }), () => item.dblclick()]) {
        await lyricsLive()
        await api({ action: "id_select_project", id: "p1" })
        await sleep(1000)
        if (!(await item.isVisible())) await w.getByText("Test line-up").first().click()
        await item.waitFor()
        await start()
        await online.waitFor()
        await sleep(2000)
        assert.equal(await lyrics(), 0, "full screen takes the lyrics off")
    }
    t.diagnostic(`screenshots in ${P}`)
})
