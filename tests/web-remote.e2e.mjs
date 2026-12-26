// Web access end to end: a BUILT app with a throw-away profile, the relay on a workers.dev preview, a real phone browser.
//   npm run build && MW_WEB_RELAY=https://<preview>.workers.dev xvfb-run -a -s "-screen 0 1920x1080x24" node --test tests/web-remote.e2e.mjs
// APP_DIR=<other checkout> runs the same checks on another build (0.9.5 fails them).
import assert from "node:assert/strict"
import fs from "node:fs"
import net from "node:net"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const ROOT = process.env.APP_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const require = createRequire(path.join(ROOT, "package.json"))
const { _electron: electron, chromium } = require("playwright")
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const P = fs.mkdtempSync(path.join(os.tmpdir(), "mw-e2e-"))
for (const dir of ["store", "home", "files/media"]) fs.mkdirSync(path.join(P, dir), { recursive: true })
const file = (name, content) => (fs.writeFileSync(path.join(P, "files", name), content), path.join(P, "files", name))
const chordpro = file("zz.cho", "{title: zz Chord Song}\n\n[Verse]\n[G]Great is thy [C]faithfulness\n")
const textSong = file("zzsong.txt", "[Verse]\nThis is a text song\nwith two lines\n")
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWmW1QAAAABJRU5ErkJggg==", "base64")
for (const name of ["a.png", "b.png"]) file("media/" + name, png)
const launch = () => electron.launch({ executablePath: require("electron"), cwd: ROOT, args: [".", "--no-sandbox", "--user-data-dir=" + path.join(P, "home/ud")], env: { ...process.env, HOME: path.join(P, "home"), MW_SANDBOX: P, NODE_ENV: "production", FS_MOCK_STORE_PATH: path.join(P, "store") } })
// own LAN ports, so another copy of the app on this computer cannot answer for this one
const PORTS = { remote: 47610, stage: 47611, controller: 47612, output_stream: 47613 }
fs.writeFileSync(path.join(P, "store/settings.json"), JSON.stringify({ ports: PORTS }))
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), "mw-web-shots")
fs.mkdirSync(SHOTS, { recursive: true })

let app, w, out, browser
const button = (label) => w.locator("button:visible", { hasText: new RegExp("^\\s*" + label + "\\s*$") }).first()
const outputText = async () => (await sleep(1500), out.evaluate(() => document.body.innerText.replace(/\s+/g, " ")))
const text = (page) => page.evaluate(() => document.body.innerText.replace(/\s+/g, " "))
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, name + ".png") })
const esc = async () => (await w.locator(".popup .popup-close").click(), sleep(800))

// opens Views, switches one page on and returns what the popup shows
async function webOn(card) {
    await w.locator("button.tb-btn", { hasText: "Views" }).click()
    const section = w.locator(`section[aria-label='${card}'] section[aria-label='Web access']`)
    await section.getByRole("switch").click()
    await section.locator(".url").waitFor({ timeout: 20000 })
    const url = await section.locator(".url").innerText()
    const pin = (await section.locator("b").first().innerText()).trim()
    await shot(w, "popup-" + card.split(" ")[0].toLowerCase())
    return { url, pin, section }
}

async function phone(url) {
    const page = await (await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true })).newPage()
    page.on("console", (m) => m.type() === "error" && console.log("phone:", m.text()))
    await page.goto(url)
    return page
}
const typePin = async (page, pin) => {
    await page.getByLabel("PIN", { exact: true }).fill(pin)
    await page.getByRole("button", { name: "Connect" }).click()
}
const other = (pin) => (pin === "000000" ? "111111" : "000000")

const portFree = (port) =>
    new Promise((resolve) =>
        net
            .createServer()
            .once("error", () => resolve(false))
            .once("listening", function () {
                this.close(() => resolve(true))
            })
            .listen(port)
    )

test.before(async () => {
    // another copy of the app on these ports would answer the Local network check instead of this one
    for (const port of Object.values(PORTS)) assert.ok(await portFree(port), `port ${port} is in use: close what holds it first`)
    browser = await chromium.launch({ channel: process.env.PHONE_CHANNEL || "chrome" })
    app = await launch()
    for (let i = 0; i < 60 && !w; i++) (await sleep(500), (w = app.windows().find((x) => x.url().includes("index.html"))))
    w.setDefaultTimeout(10000)
    await w.locator(".top").first().waitFor({ timeout: 60000 })
    await sleep(3000)
    await w.setViewportSize({ width: 1600, height: 900 })
    await w
        .getByText("Get started!")
        .click({ timeout: 10000 })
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
    await sleep(1000)
    out = app.windows().find((x) => x !== w)

    await button("New").click()
    await sleep(2000)
    await w.locator("nav button[data-tab='songs']").click()
    await button("\\+ New song").click()
    await w.getByPlaceholder("Song title").fill("zz Amazing")
    await w.getByPlaceholder(/Paste lyrics/).fill("[Verse]\nAmazing grace how sweet the sound\n\n[Chorus]\nI once was lost\nBut now am found")
    await button("\\+ Create Song").click()
    await sleep(2000)
    await w.getByText("zz Amazing", { exact: true }).first().click()
    await sleep(1200)
    await w.locator("button.golive:visible").first().click()
    await sleep(1500)
})

test.after(async () => {
    await browser?.close()
    await app?.close().catch(() => {})
    fs.rmSync(P, { recursive: true, force: true })
})

let lanPassword = ""
test("Operator view over the web: wrong PIN refused, taps reach the screen, lock respected, off disconnects", async () => {
    const web = await webOn("Operator view")
    const password = await w.locator("section[aria-label='Operator view'] section[aria-label='Web access'] b").allInnerTexts()
    lanPassword = password[1] || ""
    await esc()

    const page = await phone(web.url)
    await typePin(page, other(web.pin))
    await page.getByText("Wrong PIN").waitFor()
    await typePin(page, web.pin)
    await sleep(3000)
    if (password[1]) {
        await page.locator("input:visible").first().fill(password[1])
        await page.keyboard.press("Enter")
        await sleep(3000)
    }
    await shot(page, "phone-operator")
    assert.match(await text(page), /zz Amazing/)

    assert.match(await outputText(), /Amazing grace/)
    await page.keyboard.press("ArrowRight")
    assert.match(await outputText(), /once was lost/)

    await w.locator("button[data-title*='ock']:visible").first().click()
    await page.keyboard.press("ArrowLeft")
    assert.match(await outputText(), /once was lost/, "a locked screen moved")
    await w.locator("button[data-title*='ock']:visible").first().click()

    await w.locator("button.tb-btn", { hasText: "Views" }).click()
    await w.locator("section[aria-label='Operator view'] section[aria-label='Web access']").getByRole("switch").click()
    await page.getByText("Web access was turned off").waitFor()
    await shot(page, "phone-off")
    await page.keyboard.press("ArrowLeft")
    assert.match(await outputText(), /once was lost/)
    await esc()
})

test("Preacher view over the web: its own PIN after the web PIN, then Previous and Next", async () => {
    const web = await webOn("Preacher view")
    const own = (await web.section.locator("b").nth(1).innerText()).trim()
    await w.getByRole("button", { name: "Hand over what is live" }).click()
    await esc()

    const page = await phone(web.url)
    await typePin(page, web.pin)
    await page.getByText("Enter the PIN shown on the computer").waitFor()
    await page.locator("#pin").fill(own)
    await page.getByRole("button", { name: "Join" }).click()
    await sleep(3000)
    await shot(page, "phone-preacher")
    await page.getByRole("button", { name: /Previous/i }).click()
    assert.match(await outputText(), /Amazing grace/)
    await page.getByRole("button", { name: /Next/i }).first().click()
    assert.match(await outputText(), /once was lost/)
})

test("Stage view over the web shows what is live, from the Settings connect popup", async () => {
    await w.locator("button[data-title='Settings']").click()
    await sleep(1500)
    await w
        .locator(".mw-settings-modal")
        .getByRole("button", { name: /Remote|Connection/ })
        .first()
        .click()
    await button("Stage on the web").click()
    const section = w.locator("section[aria-label='Web access']")
    await section.getByRole("switch").click()
    await section.locator(".url").waitFor({ timeout: 20000 })
    await shot(w, "popup-connect-stage")
    const url = await section.locator(".url").innerText()
    const pin = (await section.locator("b").first().innerText()).trim()

    const page = await phone(url)
    await typePin(page, pin)
    await sleep(4000)
    await page
        .locator("button:visible, .clickable:visible")
        .first()
        .click({ timeout: 3000 })
        .catch(() => {})
    await sleep(3000)
    await shot(page, "phone-stage")
    assert.match(await text(page), /once was lost/)
})

test("the Local network page still works as before, straight from this computer", async () => {
    await w
        .locator(".popup .popup-close, .mw-settings-backdrop button[aria-label*='lose']")
        .first()
        .click({ timeout: 3000 })
        .catch(() => {})
    const page = await phone(`http://127.0.0.1:${PORTS.remote}`)
    await sleep(2000)
    if (lanPassword) {
        await page.locator("input:visible").first().fill(lanPassword)
        await page.getByRole("button", { name: "Submit" }).click()
        await sleep(3000)
    }
    await shot(page, "lan-operator")
    assert.match(await text(page), /zz Amazing/)
    assert.equal(await page.evaluate(() => typeof window.mwSocket), "undefined")
})

test("the musicians popup offers the web link and the Local network Stage view", async () => {
    await w
        .locator(".mw-settings-backdrop button", { hasText: /^\s*OK\s*$/ })
        .click({ timeout: 5000 })
        .catch(() => w.keyboard.press("Escape"))
    await sleep(800)
    await w.getByRole("button", { name: /Share(ing)? to musicians/ }).click()
    await w.getByText("Local network: Stage view").waitFor()
    await w.getByText("Web link").waitFor()
    await shot(w, "popup-musicians")
})
