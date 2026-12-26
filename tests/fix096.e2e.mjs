// Regression tests for the 0.9.6 fixes, run against a BUILT app with a throw-away profile:
//   npm run build && xvfb-run -a -s "-screen 0 1920x1080x24" node --test tests/fix096.e2e.mjs
// APP_DIR=<other checkout> runs the same checks on another build (0.9.5 fails them).
import assert from "node:assert/strict"
import fs from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const ROOT = process.env.APP_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const require = createRequire(path.join(ROOT, "package.json"))
const { _electron: electron } = require("playwright")
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const P = fs.mkdtempSync(path.join(os.tmpdir(), "mw-e2e-"))
for (const dir of ["store", "home", "files/media"]) fs.mkdirSync(path.join(P, dir), { recursive: true })
const file = (name, content) => (fs.writeFileSync(path.join(P, "files", name), content), path.join(P, "files", name))
const chordpro = file("zz.cho", "{title: zz Chord Song}\n\n[Verse]\n[G]Great is thy [C]faithfulness\n")
const textSong = file("zzsong.txt", "[Verse]\nThis is a text song\nwith two lines\n")
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWmW1QAAAABJRU5ErkJggg==", "base64")
for (const name of ["a.png", "b.png"]) file("media/" + name, png)

// APP_EXE=<packaged "My Worship.exe"> runs the same checks on a Windows test copy (its wrapper keeps every path inside MW_SANDBOX)
const launch = () => {
    const packaged = process.env.APP_EXE
    return electron.launch({
        executablePath: packaged || require("electron"),
        cwd: packaged ? path.dirname(packaged) : ROOT,
        args: [...(packaged ? [] : ["."]), "--no-sandbox", "--user-data-dir=" + path.join(P, "home/ud")],
        env: { ...process.env, HOME: path.join(P, "home"), MW_SANDBOX: P, NODE_ENV: "production", FS_MOCK_STORE_PATH: path.join(P, "store") }
    })
}

let app, w, out
const errors = []

const popupText = async () => ((await w.locator(".popup").count()) ? w.locator(".popup").first().innerText() : "")
const esc = async () => (await w.keyboard.press("Escape"), sleep(600))
const button = (label) => w.locator("button:visible", { hasText: new RegExp("^\\s*" + label + "\\s*$") }).first()
const tab = async (id) => (await w.locator(`nav button[data-tab='${id}']`).click(), sleep(1200))
const outputText = async () => (await sleep(1500), out.evaluate(() => document.body.innerText.replace(/\s+/g, " ")))
const menu = (label) =>
    app.evaluate(({ Menu }, l) => {
        const find = (m) => m.items.reduce((found, i) => found || (i.label === l ? i : i.submenu && find(i.submenu)), null)
        find(Menu.getApplicationMenu()).click()
    }, label)
const hasNativeMenu = () => app.evaluate(({ Menu }) => !!Menu.getApplicationMenu())
const openRecent = async () => {
    if (await hasNativeMenu()) return menu("Open Recent")
    await w.locator(".menus #file").click()
    await w.locator(".contextMenu").getByText("Open Recent").click()
}
const setFiles = (paths) => app.evaluate((e, p) => (global.__open = p), paths)
const songCount = async () => Number((await w.locator("body").innerText()).match(/Songs\s+(\d+)/i)?.[1])

async function importFile(format, filePath) {
    await tab("songs")
    await setFiles([filePath])
    await w.locator(".top button[data-title^='Open / Import']").click() // the one Import control
    await sleep(900)
    await w.locator(".popup button:visible", { hasText: new RegExp("^\\s*" + format + "\\s*$") }).first().click()
    await sleep(1500)
    const next = w.locator(".popup button:visible", { hasText: /^\s*(Choose file|Select file|Import|Continue|OK)/ }).last()
    if (await next.count()) await next.click().catch(() => {})
    await sleep(3500)
    for (let i = 0; i < 2 && (await popupText()); i++) await esc()
}

async function newSong(title, lyrics) {
    await tab("songs")
    await button("\\+ New song").click()
    await w.getByPlaceholder("Song title").fill(title)
    await w.getByPlaceholder(/Paste lyrics/).fill(lyrics)
    await button("\\+ Create Song").click()
    await sleep(2000)
}

const openSong = async (title) => (await tab("songs"), await w.getByText(title, { exact: true }).first().click(), sleep(1200))
const goLive = async (title) => (await openSong(title), await w.locator("button.golive:visible").first().click(), sleep(1200))
const savedServices = async () => {
    await w.keyboard.press("Control+s")
    await sleep(2500)
    return Object.values(JSON.parse(fs.readFileSync(path.join(P, "store/projects.json"), "utf8")).projects)
}

test.before(async () => {
    app = await launch()
    await app.evaluate(({ dialog, shell }, dir) => {
        global.__open = [dir]
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: global.__open })
        dialog.showOpenDialogSync = () => global.__open
        dialog.showMessageBox = async () => ({ response: 0 })
        shell.openExternal = async () => {}
        shell.openPath = async () => ""
    }, P)
    for (let i = 0; i < 60 && !w; i++) (await sleep(500), (w = app.windows().find((x) => x.url().includes("index.html"))))
    const watch = (page) => page.on("console", (m) => m.type() === "error" && errors.push(m.text()))
    w.setDefaultTimeout(10000)
    watch(w)
    app.on("window", watch)
    await w.locator(".top").first().waitFor({ timeout: 60000 })
    await sleep(3000)
    await w.setViewportSize({ width: 1600, height: 900 })
    await w.getByText("Get started!").click({ timeout: 10000 }).catch(() => {})
    await sleep(2000)
    await w.locator("#guideButtons").getByText("Skip").click({ timeout: 3000 }).catch(() => {})
    await w.locator(".popup button", { hasText: /^\s*No\s*$/ }).click({ timeout: 3000 }).catch(() => {})
    await sleep(1000)
    out = app.windows().find((x) => x !== w)

    await button("New").click()
    await sleep(2000)
    await newSong("zz Amazing", "[Verse]\nAmazing grace how sweet the sound\n\n[Chorus]\nI once was lost\nBut now am found")
})

// a failed test must not leave a window open over the next one
test.beforeEach(async () => {
    for (const backdrop of [".ew-backdrop", ".mw-settings-backdrop"]) {
        const ok = w.locator(backdrop + " button", { hasText: /^\s*OK\s*$/ })
        if (await ok.count()) await ok.first().click({ timeout: 3000 }).catch(() => {})
    }
    for (let i = 0; i < 2; i++) await w.keyboard.press("Escape")
    await sleep(500)
})

test.after(async () => {
    await app?.close().catch(() => {})
    fs.rmSync(P, { recursive: true, force: true })
})

test("#2 arrows on a live Bible verse step the verse, not the selected song", async () => {
    await goLive("zz Amazing")
    await tab("scripture")
    await sleep(2500)
    await w.getByText("King James Version").first().click()
    await sleep(2000)
    await w.getByText("And the earth was without form", { exact: false }).first().click()
    assert.match(await outputText(), /without form/)
    await w.keyboard.press("ArrowRight")
    const next = await outputText()
    assert.doesNotMatch(next, /Amazing grace/)
    assert.match(next, /Let there be light/i)
    await w.keyboard.press("F1")
})

test("#3 ChordPro and text imports from the Songs tab are listed as songs", async () => {
    await tab("songs")
    const before = await songCount()
    await w.locator("button.ew-tab", { hasText: "Presentations" }).click().catch(() => {})
    await importFile("ChordPro", chordpro)
    await importFile("Text file", textSong)
    await tab("songs")
    assert.equal(await songCount(), before + 2)
})

test("#4 the More menu stays inside the window on the Media tab", async () => {
    await tab("media")
    await button("More ▾").click()
    const box = await w.locator(".ew-more-menu").boundingBox()
    assert.ok(box.y >= 0 && box.y + box.height <= 900, "menu at y=" + box.y)
    await button("More ▾").click()
})

test("#10c the Media footer counts the files that are shown", async () => {
    await tab("media")
    await setFiles([path.join(P, "files/media")])
    await w.getByText(/Add folder|New folder/i).first().click()
    await sleep(3000)
    await w.getByText("media", { exact: true }).last().click().catch(() => {})
    await sleep(2000)
    assert.match(await w.locator(".ew-footer-count").innerText(), /^2 media items$/)
})

test("#6 Logo shows a picture and a second press brings the slide back", async () => {
    await goLive("zz Amazing")
    const images = () => out.evaluate(() => [...document.images].filter((i) => i.naturalWidth > 1).length)
    const before = await images()
    await w.locator("button[data-action='logo']").click()
    await sleep(1800)
    assert.ok((await images()) > before, "no logo picture on the output")
    await w.locator("button[data-action='logo']").click()
    assert.match(await outputText(), /Amazing grace/)
    assert.equal(await images(), before)
})

test("#7 no permanently disabled buttons on Service Intervals and Slide Labels", async () => {
    await w.locator("button[data-title='Settings']").click()
    await sleep(1500)
    for (const [page, label] of [["Service Intervals", "Add Service Interval"], ["Slide Labels", "Add Label"]]) {
        await w.getByText(page, { exact: true }).last().click()
        await sleep(600)
        assert.equal(await w.getByRole("button", { name: label }).count(), 0, label)
    }
})

test("#8 no dead error-reporting switch, and nothing tries to report", async () => {
    const settings = w.locator(".mw-settings-backdrop")
    await w.locator("button[data-title='Settings']").click()
    await sleep(1500)
    await settings.getByText("Advanced", { exact: true }).click()
    await settings.locator("button", { hasText: /^\s*Other\s*$/ }).click()
    await sleep(800)
    assert.doesNotMatch(await settings.innerText(), /error reporting/i)
    await settings.locator("button", { hasText: /^\s*OK\s*$/ }).click()
    assert.deepEqual(errors.filter((e) => /sentry/i.test(e)), [])
})

test("#9 Open Recent lists the service that was just created, and opens it", async () => {
    await openRecent()
    const service = w.locator(".ew-modal .ew-body button").first()
    await service.waitFor({ timeout: 5000 })
    await service.click()
    await w.locator(".ew-backdrop").waitFor({ state: "detached", timeout: 5000 })
})

test("Escape closes the Open Recent window", async () => {
    await openRecent()
    await w.locator(".ew-backdrop").waitFor({ timeout: 5000 })
    await w.keyboard.press("Escape")
    await w.locator(".ew-backdrop").waitFor({ state: "detached", timeout: 5000 })
})

test("#10a,b readable button names and slide list text", async () => {
    await openSong("zz Amazing")
    const names = await w.locator("[aria-label]").evaluateAll((all) => all.map((a) => a.getAttribute("aria-label")))
    assert.deepEqual(names.filter((name) => /<[a-z/]/i.test(name)), [])
    await w.locator("button:visible", { hasText: /^\s*Edit\s*$/ }).last().click() // not the menu bar's Edit
    await sleep(2000)
    await w.getByText("Slides", { exact: true }).last().click().catch(() => {})
    await sleep(600)
    const list = await w.locator("body").innerText()
    assert.doesNotMatch(list, /lostBut/)
    assert.match(list, /lost But/, list.slice(0, 700).replace(/\n/g, " / "))
    await button("Cancel").click().catch(esc)
    await sleep(800)
})

test("observations: Autopilot without its model, panel over a popup, new category name", async () => {
    await tab("show")
    assert.doesNotMatch(await w.locator("button.tb-btn.ap").innerText(), /\bON\b/)
    await w.locator("button.tb-btn.ap").click()
    await sleep(800)
    await button("Views").click()
    await sleep(1000)
    assert.equal(await w.locator("[data-autopilot].panel").count(), 0, "Autopilot panel covers the popup")
    await esc()
    await esc()
    await w.locator("button.ew-tab", { hasText: "Presentations" }).click()
    await sleep(1500)
    await w.getByText("New category").first().click()
    await sleep(1000)
    await w.keyboard.press("Enter")
    await tab("songs")
    await tab("show")
    await w.locator("button.ew-tab", { hasText: "Presentations" }).click()
    await sleep(1000)
    assert.doesNotMatch(await w.locator("body").innerText(), /Unnamed/)
})

test("#5 a stage message appears on the default stage layout", async () => {
    await tab("stage")
    await w.getByText("Create stage output").first().click()
    await sleep(5000)
    // creating a stage output opens its settings
    await w.locator(".mw-settings-backdrop button", { hasText: /^\s*OK\s*$/ }).click({ timeout: 5000 }).catch(esc)
    await sleep(1000)
    await tab("show")
    await w.locator("button[data-action='chat']").click()
    await sleep(1000)
    await w.getByText("Wrap up", { exact: true }).first().click()
    await sleep(3000)
    const shown = []
    for (const page of app.windows().filter((x) => x !== w)) shown.push(await page.evaluate(() => document.body.innerText).catch(() => ""))
    assert.ok(shown.some((text) => text.includes("Wrap up")), "no output window shows the message")
})

test("the native menu has no permanently dead items, and Logo and Go Live work from it", async (t) => {
    if (!(await hasNativeMenu())) return t.skip("Windows has no native menu")
    const dead = await app.evaluate(({ Menu }) => {
        const walk = (menu) => menu.items.flatMap((item) => [...(item.label && !item.enabled && !item.role ? [item.label] : []), ...(item.submenu ? walk(item.submenu) : [])])
        return walk(Menu.getApplicationMenu())
    })
    assert.deepEqual(dead, [])
    await goLive("zz Amazing")
    await menu("Show Logo on Live Output")
    await sleep(1500)
    assert.match(await w.locator("button[data-action='logo']").getAttribute("class"), /active/)
    await menu("Show Logo on Live Output")
    await w.keyboard.press("F1")
    await sleep(800)
    await tab("show")
    await menu("Go Live")
    assert.match(await outputText(), /Amazing grace|I once was lost/)
})

test("Check for Updates answers, and a new output does not point at an Unnamed style", async () => {
    if (await hasNativeMenu()) {
        await menu("Check for Updates...")
        await w.getByText(/installed app|latest version|updates are turned off|New version/i).first().waitFor({ timeout: 8000 })
    }
    await w.locator("button[data-title='Settings']").click()
    await sleep(1500)
    const settings = w.locator(".mw-settings-backdrop")
    await settings.getByText("Main Output", { exact: true }).first().click()
    await sleep(800)
    assert.doesNotMatch(await settings.innerText(), /Unnamed/)
    await settings.locator("button", { hasText: /^\s*OK\s*$/ }).click()
})

// last: on 0.9.5 this destroys the service list for everything after it
// ---- rows the 0.9.5 report marked NOT TESTED ----
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isSymbolicLink() ? [] : e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]))
const closeSettings = async () => {
    const ok = w.locator(".mw-settings-backdrop button", { hasText: /^\s*OK\s*$/ })
    if (await ok.count()) await ok.first().click()
    await sleep(700)
}
const settingsFiles = async () => {
    await w.locator(".top button[data-title='Settings']").click()
    const m = w.locator(".mw-settings-backdrop")
    await m.getByText("Advanced", { exact: true }).first().click()
    await sleep(500)
    await m.getByText("Files", { exact: true }).first().click()
    await sleep(800)
    return m
}

test("export: the open service and all songs are written to disk", async () => {
    for (const choice of ["Current project", "All shows"]) {
        const started = Date.now() - 1000
        await w.keyboard.press("Control+e")
        await sleep(900)
        await w.locator(".popup button", { hasText: choice }).first().click()
        await sleep(900)
        const format = w.locator(".popup button", { hasText: /^\s*(Project|Text|TXT)\s*$/ })
        if (await format.count()) await format.first().click()
        await sleep(900)
        const go = w.locator(".popup button", { hasText: /^\s*Export(\s*\d+)?\s*$/ })
        if (await go.count()) await go.last().click()
        await sleep(4000)
        assert.ok(walk(P).some((f) => /\.(project|show|txt)$/i.test(f) && /export/i.test(f) && fs.statSync(f).mtimeMs > started), choice + ": no file written")
        await esc()
    }
})

test("2-line split and Undo change a four-line slide and put it back", async () => {
    // a .show file is imported as it is, so the slide keeps its four lines
    const text = (value) => ({ align: "", text: [{ value, style: "" }] })
    const items = [{ type: "text", style: "top:0px;left:0px;width:1920px;height:1080px;", align: "", lines: ["Line one", "Line two", "Line three", "Line four"].map(text) }]
    const four = { name: "zz Four", category: "song", settings: { activeLayout: "a", template: null }, timestamps: { created: 1, modified: 1, used: null }, meta: {}, media: {}, slides: { v: { group: "Verse", color: "", settings: {}, notes: "", items } }, layouts: { a: { name: "", notes: "", slides: [{ id: "v" }] } } }
    await importFile("Show", file("four.show", JSON.stringify(["zzfour", four])))
    const slides = async () => (await openSong("zz Four"), w.locator(".center .slides").first().innerText())
    const whole = await slides()
    await button("2-line split").click()
    await sleep(1500)
    await w.locator(".popup button, .ew-backdrop button", { hasText: /^\s*(Yes|OK|Continue|Confirm)\s*$/ }).first().click().catch(() => {})
    await sleep(5000)
    const split = await slides()
    assert.notEqual(split, whole, "split changed nothing")
    await button("Undo split").click()
    await sleep(1500)
    await w.locator(".popup button, .ew-backdrop button", { hasText: /^\s*(Yes|OK|Continue|Confirm)\s*$/ }).first().click().catch(() => {})
    await sleep(5000)
    assert.equal(await slides(), whole, "undo did not restore the slide")
})

test("Tab in the Bible reference box moves to the next translation", async () => {
    await w.keyboard.press("Control+b")
    const box = w.locator(".bibleFast")
    await box.locator("input").first().fill("john 3:16")
    await sleep(1500)
    const first = await box.innerText()
    await box.locator("input").first().press("Tab")
    await sleep(1500)
    assert.notEqual(await box.innerText(), first)
    await esc()
})

test("backup everything, delete a song, restore brings it back", async () => {
    await newSong("zz Restore Me", "[Verse]\nKeep this one\nplease")
    await w.keyboard.press("Control+s")
    await sleep(2000)
    let m = await settingsFiles()
    await m.getByText("Backup everything").click()
    await sleep(6000)
    await closeSettings()
    await openSong("zz Restore Me")
    await w.locator(".songs button.row", { hasText: "zz Restore Me" }).click({ button: "right" })
    await sleep(600)
    await w.locator(".contextMenu").getByText("Delete", { exact: true }).click()
    await sleep(800)
    await w.locator(".popup button, .ew-backdrop button", { hasText: /^\s*Delete/ }).last().click()
    await w.keyboard.press("Control+s")
    await sleep(2000)
    assert.equal(await w.locator(".songs button.row", { hasText: "zz Restore Me" }).count(), 0, "not deleted")
    m = await settingsFiles()
    await m.getByText("Restore", { exact: true }).click()
    await sleep(2000)
    await w.locator(".popup button", { hasText: /\d{4}-\d\d-\d\d/ }).first().click()
    await sleep(800)
    await w.locator(".popup button", { hasText: /^\s*(Yes|OK|Continue|Confirm)\s*$/ }).last().click() // restore asks first
    await sleep(8000)
    await esc()
    await closeSettings()
    await tab("songs")
    assert.equal(await w.locator(".songs button.row", { hasText: "zz Restore Me" }).count(), 1, "not restored")
})

test("phone pages: remote puts a slide live, stage shows it, preacher steps back", async () => {
    // an earlier test may have replaced the output window
    const liveText = async () => ((out = app.windows().find((x) => x !== w && !x.isClosed() && !x.url().startsWith("http:")) || out), outputText())
    await tab("songs")
    await goLive("zz Amazing")
    await w.locator(".top button[data-title^='Preacher and Operator']").click()
    await sleep(1500)
    const cards = w.locator(".popup .cards section")
    const preacher = cards.filter({ hasText: /Preacher can|Preacher cannot|PIN/ }).first()
    const toggle = preacher.locator("[role=switch]")
    if ((await toggle.getAttribute("aria-checked")) !== "true") await toggle.click()
    await sleep(3000)
    const codes = await cards.locator("p > b").allInnerTexts()
    await esc()
    for (const port of [5510, 5511, 5512]) {
        const opened = app.waitForEvent("window")
        await app.evaluate(({ BrowserWindow }, url) => new BrowserWindow({ width: 390, height: 844, webPreferences: { partition: "phone" } }).loadURL(url), "http://localhost:" + port)
        const page = await opened
        await sleep(3500)
        if (port === 5511) assert.match(await page.locator("body").innerText(), /once was lost|Amazing grace/)
        if (port !== 5511) {
            const code = codes.find((c) => c.startsWith(port === 5510 ? "Password" : "PIN")).match(/\d{3,}/)[0]
            await page.locator("input").first().fill(code)
            await page.locator("input").first().press("Enter")
            await sleep(3000)
            if (port === 5510) {
                await page.getByText("zz Amazing", { exact: true }).first().click()
                await sleep(2000)
                await page.getByText("I once was lost").first().click({ force: true })
                await sleep(1500)
                assert.match(await liveText(), /I once was lost/)
            } else {
                await page.getByRole("button", { name: /Previous|Back/ }).first().click()
                await sleep(1500)
                assert.match(await liveText(), /Amazing grace/)
            }
        }
    }
})

test("Escape closes the Open programme popup and leaves the live screen alone", async () => {
    // earlier tests leave phone windows open and may have replaced the output window
    const liveText = async () => ((out = app.windows().find((x) => x !== w && !x.isClosed() && !x.url().startsWith("http:")) || out), outputText())
    await goLive("zz Amazing")
    const before = await liveText()
    assert.match(before, /Amazing grace/)
    await tab("show")
    await w.locator("button:visible", { hasText: "Open programme" }).first().click()
    await sleep(800)
    assert.equal(await w.locator(".modal").count(), 1)
    await w.keyboard.press("Escape")
    await sleep(800)
    assert.equal(await w.locator(".modal").count(), 0, "popup still open")
    assert.equal(await liveText(), before, "Escape reached the live screen")
})

// the in-app menu bar exists only on Windows (no native menu there), so report win32 and reload
async function chooseInWindowsMenu(menuId, label) {
    if (!(await w.locator(".menus #file").count())) {
        await app.evaluate(() => (process.mainModule.require("os").platform = () => "win32"))
        await w.reload()
        await w.locator(".menus #file").waitFor({ timeout: 60000 })
        await sleep(3000)
    }
    await w.locator(".menus #" + menuId).click()
    const item = w.locator(".contextMenu [role=menuitem]", { hasText: label })
    assert.equal(await item.count(), 1, label)
    await item.focus()
    await w.keyboard.press("Enter")
    await sleep(1200)
}

test("Windows File menu opens Reports with all three reports", async () => {
    await chooseInWindowsMenu("file", "Reports")
    for (const name of ["Service Summary", "Song Activity", "Song List"]) assert.match(await popupText(), new RegExp(name))
})

test("Windows Edit menu resets song themes only after asking", async () => {
    await w.evaluate(() => {
        window.__asked = []
        window.confirm = (message) => (window.__asked.push(message), false)
    })
    await chooseInWindowsMenu("edit", "Reset songs to default theme")
    assert.match((await w.evaluate(() => window.__asked || [])).join(), /Reset all songs to the default theme/)
})

test("#1 + Add to Service keeps every item of the service", async () => {
    for (const title of ["zz Amazing", "zz Chord Song"]) {
        await openSong(title).catch(() => openSong("zz Amazing"))
        await button("\\+ Add to Service").click()
        await sleep(1200)
    }
    const services = await savedServices()
    for (const service of services) assert.ok(Array.isArray(service.shows), JSON.stringify(service.shows))
    assert.ok(services.some((service) => service.shows.length >= 2))
})

test("#1 a damaged service file is repaired on the next start", async () => {
    await app.close()
    const storeFile = path.join(P, "store/projects.json")
    const data = JSON.parse(fs.readFileSync(storeFile, "utf8"))
    const id = Object.keys(data.projects).find((key) => data.projects[key].shows.length)
    const added = data.projects[id].shows[0]
    data.projects[id].shows = added // what 0.9.5 wrote
    fs.writeFileSync(storeFile, JSON.stringify(data))

    app = await launch()
    w = undefined
    for (let i = 0; i < 60 && !w; i++) (await sleep(500), (w = app.windows().find((x) => x.url().includes("index.html"))))
    await w.locator(".top").first().waitFor({ timeout: 60000 })
    await sleep(6000)
    const repaired = JSON.parse(fs.readFileSync(storeFile, "utf8")).projects[id].shows
    assert.ok(Array.isArray(repaired), "still damaged: " + JSON.stringify(repaired))
    assert.ok(repaired.some((item) => item.id === added.id))
})
