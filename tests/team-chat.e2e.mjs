// Team Chat end-to-end against the BUILT app:
// - Real Electron app + local LAN /team server + local relay running myworship-site-web/src/relay.js
// - Two Chromium mobile clients (one LAN, one Web relay) join with the 6-digit operator code
// - Bidirectional chat (phone1 -> operator -> phone2, phone2 -> operator -> phone1, operator -> both)
// - Slide control hidden/blocked by default, works ONLY when operator grants it, stops when revoked
// - End access kicks both clients
// - 5 wrong codes trigger 1-minute lockout (even the right code is rejected while locked)
import assert from "node:assert/strict"
import fs from "node:fs"
import http from "node:http"
import net from "node:net"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import test from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const ROOT = process.env.APP_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const SITE_WEB = process.env.SITE_WEB_DIR || path.resolve(ROOT, "..", "myworship-site-web")
const require = createRequire(path.join(ROOT, "package.json"))
const { _electron: electron, chromium } = require("playwright")
const { WebSocketServer } = require("ws")
const { Room, roomOf } = await import(pathToFileURL(path.join(SITE_WEB, "src", "relay.js")).href)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const otherCode = (code) => (code === "000000" ? "111111" : "000000")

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

// Local HTTP + WS relay backed by myworship-site-web/src/relay.js + myworship-site-web/public/
function startLocalRelay(port) {
    const rooms = new Map()
    const pubDir = path.join(SITE_WEB, "public")
    const mime = { ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png", ".json": "application/json" }

    const server = http.createServer((req, res) => {
        const cleanPath = new URL(req.url || "/", "http://127.0.0.1").pathname
        let filePath = path.join(pubDir, cleanPath.replace(/^\/+/, ""))
        if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) filePath = path.join(filePath, "index.html")
        if (!filePath.startsWith(pubDir) || !fs.existsSync(filePath)) {
            res.writeHead(404)
            return res.end("Not found")
        }
        res.writeHead(200, { "content-type": mime[path.extname(filePath)] || "application/octet-stream" })
        fs.createReadStream(filePath).pipe(res)
    })

    const wss = new WebSocketServer({ noServer: true })
    server.on("upgrade", async (req, socket, head) => {
        const match = new URL(req.url || "/", "http://127.0.0.1").pathname.match(/^\/remote\/ws\/([A-Za-z0-9_-]{22})$/)
        if (!match) return socket.destroy()
        const hostKey = req.headers["x-host-key"]
        if (hostKey && (await roomOf(String(hostKey))) !== match[1]) return socket.destroy()

        wss.handleUpgrade(req, socket, head, (ws) => {
            if (!rooms.has(match[1])) rooms.set(match[1], new Room())
            const room = rooms.get(match[1])
            const link = hostKey ? room.host(ws) : room.phone(ws, String(req.headers["user-agent"] || ""))
            ws.on("message", (data) => link.message(String(data)))
            ws.on("close", () => link.close())
            ws.on("error", () => link.close())
        })
    })

    return new Promise((resolve, reject) => {
        server.once("error", reject)
        server.listen(port, "127.0.0.1", () => resolve({ server, wss, close: () => new Promise((r) => (wss.close(), server.close(() => r()))) }))
    })
}

const PORTS = { remote: 47710, stage: 47711, controller: 47712, output_stream: 47713 }
const RELAY_PORT = 47719

const P = fs.mkdtempSync(path.join(os.tmpdir(), "mw-team-e2e-"))
for (const dir of ["store", "home", "files"]) fs.mkdirSync(path.join(P, dir), { recursive: true })
fs.writeFileSync(path.join(P, "store/settings.json"), JSON.stringify({ ports: PORTS }))

let relay, app, w, out, browser

const button = (label) => w.locator("button:visible", { hasText: new RegExp("^\\s*" + label + "\\s*$") }).first()
const outputText = async () => (await sleep(1200), out.evaluate(() => document.body.innerText.replace(/\s+/g, " ")))

async function openMobilePage(url) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true })
    const page = await ctx.newPage()
    page.on("console", (m) => m.type() === "error" && console.log("phone console:", m.text()))
    await page.goto(url, { waitUntil: "domcontentloaded" })
    return page
}

test.before(async () => {
    for (const port of [...Object.values(PORTS), RELAY_PORT]) {
        assert.ok(await portFree(port), `port ${port} is in use`)
    }
    relay = await startLocalRelay(RELAY_PORT)
    browser = await chromium.launch({ channel: process.env.PHONE_CHANNEL || "chrome" })

    app = await electron.launch({
        executablePath: require("electron"),
        cwd: ROOT,
        args: [".", "--no-sandbox", "--user-data-dir=" + path.join(P, "home/ud")],
        env: {
            ...process.env,
            HOME: path.join(P, "home"),
            MW_SANDBOX: P,
            MW_WEB_RELAY: `http://127.0.0.1:${RELAY_PORT}`,
            NODE_ENV: "production",
            FS_MOCK_STORE_PATH: path.join(P, "store")
        }
    })

    for (let i = 0; i < 60 && !w; i++) {
        await sleep(500)
        w = app.windows().find((x) => x.url().includes("index.html"))
    }
    assert.ok(w, "Main window did not open")
    w.setDefaultTimeout(15000)
    await w.locator(".top").first().waitFor({ timeout: 60000 })
    await sleep(2500)
    await w.setViewportSize({ width: 1600, height: 900 })

    // Dismiss onboarding popups if present
    await w.getByText("Get started!").click({ timeout: 5000 }).catch(() => {})
    await sleep(1000)
    await w.locator("#guideButtons").getByText("Skip").click({ timeout: 2500 }).catch(() => {})
    await w.locator(".popup button", { hasText: /^\s*No\s*$/ }).click({ timeout: 2500 }).catch(() => {})
    await w.locator(".popup .popup-close").click({ timeout: 2000 }).catch(() => {})
    await sleep(1000)

    out = app.windows().find((x) => x !== w)
    assert.ok(out, "Output window did not open")

    // Create a 2-slide song and go live so slide grant/revoke can be verified on the real output
    await button("New").click().catch(() => {})
    await sleep(1000)
    await w.locator("button[data-tab='songs'], nav button:has-text('Songs'), .nav-tab:has-text('Songs')").first().click()
    await sleep(600)
    await button("\\+ New song").click()
    await w.getByPlaceholder("Song title").fill("zz Team Song")
    await w.getByPlaceholder(/Paste lyrics/).fill("[Verse]\nSlide one praise line\n\n[Chorus]\nSlide two chorus line")
    await button("\\+ Create Song").click()
    await sleep(1500)
    await w.getByText("zz Team Song", { exact: true }).first().click()
    await sleep(1000)
    await w.locator("button.golive:visible").first().click()
    await sleep(1500)
    assert.match(await outputText(), /Slide one praise line/)
})

test.after(async () => {
    await browser?.close()
    await app?.close().catch(() => {})
    await relay?.close().catch(() => {})
    fs.rmSync(P, { recursive: true, force: true })
})

test("Team chat e2e: LAN + Web clients join with 6-digit code, bidirectional chat, slide control only by operator grant, End access kicks both, wrong code lockout", async () => {
    const dock = w.locator("[data-testid='live-chat-dock']")
    await dock.waitFor()

    // 1. Operator clicks "Share to team"
    await dock.getByRole("button", { name: "Share to team" }).click()
    await dock.locator("[data-testid='team-chat-access']").waitFor()

    const code = (await dock.locator("[data-testid='team-code']").innerText()).trim()
    assert.match(code, /^\d{6}$/, `Expected 6-digit team code, got: ${code}`)

    // Wait for web relay connection
    await w.waitForFunction(
        () => {
            const box = document.querySelector("[data-testid='team-web-box']")
            return box && box.getAttribute("data-url")?.includes("/remote/team#") && !!box.querySelector("img")
        },
        { timeout: 15000 }
    )
    const webUrl = await dock.locator("[data-testid='team-web-box']").getAttribute("data-url")
    const lanUrl = `http://127.0.0.1:${PORTS.stage}/team`
    assert.ok(webUrl && webUrl.startsWith(`http://127.0.0.1:${RELAY_PORT}/remote/team#`), `Unexpected webUrl: ${webUrl}`)

    // 2. Client 1 (Sarah) opens LAN /team, wrong code rejected, then right code joins
    const sarah = await openMobilePage(lanUrl)
    await sarah.locator("#nameInput").fill("Sarah")
    await sarah.locator("#codeInput").fill(otherCode(code))
    await sarah.locator("#joinGate button[type='submit']").click()
    await sarah.locator("#joinError", { hasText: /Wrong code/ }).waitFor()

    await sarah.locator("#codeInput").fill(code)
    await sarah.locator("#joinGate button[type='submit']").click()
    await sarah.locator("#statusBadge", { hasText: /Connected · Sarah/ }).waitFor()

    // 3. Client 2 (David) opens Web relay /remote/team#<room>.<secret>, enters name + same 6-digit code
    const david = await openMobilePage(webUrl)
    await david.locator("#nameInput").fill("David")
    await david.locator("#joinGate button[type='submit']").click()
    await david.getByLabel("PIN", { exact: true }).fill(code)
    await david.getByRole("button", { name: "Connect" }).click()
    await david.locator("#statusBadge", { hasText: /Connected · David/ }).waitFor()

    // 4. Bidirectional chat between both phones and operator
    await sarah.locator("#chatInput").fill("Mic 2 needs gain")
    await sarah.locator("#chatForm button[type='submit']").click()
    await dock.locator(".team-feed", { hasText: "Mic 2 needs gain" }).waitFor()
    await david.locator("#feed", { hasText: "Mic 2 needs gain" }).waitFor()

    await david.locator("#quicks button", { hasText: "Ready" }).click()
    await dock.locator(".team-feed", { hasText: "Ready" }).waitFor()
    await sarah.locator("#feed", { hasText: "Ready" }).waitFor()

    await dock.locator(".team-form input").fill("Got it, stand by")
    await dock.locator(".team-form button[type='submit']").click()
    await sarah.locator("#feed", { hasText: "Got it, stand by" }).waitFor()
    await david.locator("#feed", { hasText: "Got it, stand by" }).waitFor()

    // 5. Slide control is hidden by default; operator grants Sarah, Sarah advances slide, operator revokes
    assert.equal(await sarah.locator("#slideControls").isVisible(), false, "Sarah must not see slide controls before grant")
    assert.equal(await david.locator("#slideControls").isVisible(), false, "David must not see slide controls before grant")

    const sarahRow = dock.locator(".member-row[data-member='Sarah']")
    await sarahRow.waitFor()
    await sarahRow.locator("[data-testid='grant-slides-btn']").click()
    await sarahRow.locator("[data-testid='grant-slides-btn']", { hasText: "Slides: ON" }).waitFor()
    await sarah.locator("#slideControls").waitFor({ state: "visible" })
    assert.equal(await david.locator("#slideControls").isVisible(), false, "David must still not have slide controls")

    await sarah.locator("#slideControls button[data-slide='next']").click()
    assert.match(await outputText(), /Slide two chorus line/)

    // Revoke Sarah's slide grant
    await sarahRow.locator("[data-testid='grant-slides-btn']").click()
    await sarahRow.locator("[data-testid='grant-slides-btn']", { hasText: "Slides: OFF" }).waitFor()
    await sarah.locator("#slideControls").waitFor({ state: "hidden" })

    // 6. End access kicks both LAN and Web clients
    await dock.locator(".end-btn").click()
    await sarah.locator("#endedGate").waitFor({ state: "visible" })
    await david.getByText(/Web access was turned off|Access ended/).first().waitFor()

    // 7. Wrong-code lockout (5 wrong tries locks out even the right code)
    await dock.getByRole("button", { name: "Share to team" }).click()
    await dock.locator("[data-testid='team-chat-access']").waitFor()
    const code2 = (await dock.locator("[data-testid='team-code']").innerText()).trim()
    assert.match(code2, /^\d{6}$/)

    const intruder = await openMobilePage(lanUrl)
    await intruder.locator("#nameInput").fill("Intruder")
    for (let i = 0; i < 5; i++) {
        await intruder.locator("#codeInput").fill(otherCode(code2))
        await intruder.locator("#joinGate button[type='submit']").click()
        await sleep(150)
    }
    // 6th try with the RIGHT code must be locked out
    await intruder.locator("#codeInput").fill(code2)
    await intruder.locator("#joinGate button[type='submit']").click()
    await intruder.locator("#joinError", { hasText: /Too many wrong codes/ }).waitFor()

    // Clean up
    await dock.locator(".end-btn").click()
})
