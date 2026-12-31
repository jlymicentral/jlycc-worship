// Team Chat + 0.9.9 QA fixes end-to-end against the BUILT app:
// - C1 + 098 M6: Verse request ("John 3:16") on Songs page goes LIVE immediately without opening Scripture tab
// - C2: Dedicated gated Team server (not Stage); no-code socket cannot receive or inject chat; End access stops the server
// - C3: ONE share path (chat-only gate) for button and typed "share"; remote password never overwritten
// - H1: Share state + End access button survive leaving to Stage page and returning
// - M3: Command countdown shows visible ticking timer bar + Stop button
// - M5: Bottom drawer stays mounted (closed) on Show page so media/themes/overlays can be dragged onto slides
// - Two Chromium mobile clients (LAN + Web relay) join with 6-digit code, bidirectional chat, slide control only by grant, End access kicks both, 5-wrong-code lockout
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
const TEAM_PORT = PORTS.stage + 3 // 47714
const RELAY_PORT = 47719
const SAVED_REMOTE_PASS = "keep-me-999"

const P = fs.mkdtempSync(path.join(os.tmpdir(), "mw-team-e2e-"))
for (const dir of ["store", "home", "files"]) fs.mkdirSync(path.join(P, dir), { recursive: true })
fs.writeFileSync(
    path.join(P, "store/settings.json"),
    JSON.stringify({
        ports: PORTS,
        disabledServers: { remote: true, stage: false, controller: true, output_stream: true },
        serverData: { remote: { password: SAVED_REMOTE_PASS } }
    })
)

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
    for (const port of [...Object.values(PORTS), TEAM_PORT, RELAY_PORT]) {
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

    // Create a 2-slide song and go live
    await button("New").click().catch(() => {})
    await sleep(1000)
    await w.locator("button[data-tab='songs'], nav button:has-text('Songs'), .nav-tab:has-text('Songs')").first().click()
    await sleep(600)
    await button("\\+ New song").click()
    await w.getByPlaceholder("Song title").fill("zz Team Song")
    await w.getByPlaceholder(/Paste or edit lyrics/).fill("[Verse]\nSlide one praise line\n\n[Chorus]\nSlide two chorus line")
    await button("\\+ Save Song").click()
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

test("0.9.9 built-app e2e: C1 verse on Songs, M3 countdown, M5 Show drawer, C3 one share path, C2 gated server + no-code rejected + End stops server, H1 page switch, 2 clients chat/slides/lockout", async () => {
    const dock = w.locator("[data-testid='live-chat-dock']")
    await dock.waitFor()

    // --- C1 + 098 M6: Verse request from Songs page goes LIVE immediately without opening Scripture tab ---
    await dock.getByRole("button", { name: "AI", exact: true }).click()
    const cmdBox = w.locator("[data-testid='command-chatbox']")
    await cmdBox.waitFor()

    // C3 check: AI tab has NO duplicate "Share to team" button
    assert.equal(await cmdBox.getByRole("button", { name: /Share to team/i }).count(), 0, "AI tab must not have a second Share button")

    const cmdInput = cmdBox.locator("textarea[aria-label='AI Assistant input']")
    await cmdInput.fill("John 3:16")
    await cmdInput.press("Enter")
    await cmdBox.locator("[data-testid='command-preview-card']").waitFor()
    await sleep(450)
    await cmdInput.press("Enter")
    assert.match(await outputText(), /For God so loved the world/i, "C1: John 3:16 must go live immediately from Songs page")

    // --- M3: Command countdown shows visible ticking timer bar + Stop button ---
    await cmdInput.fill("countdown 2")
    await cmdInput.press("Enter")
    await cmdBox.locator("[data-testid='command-preview-card']").waitFor()
    await sleep(450)
    await cmdInput.press("Enter")
    await cmdBox.locator("[data-testid='command-countdown-bar']").waitFor()
    await cmdBox.locator("[data-testid='command-countdown-bar'] button", { hasText: "Stop" }).click()
    await cmdBox.locator("[data-testid='command-countdown-bar']").waitFor({ state: "hidden" })

    // Re-put our 2-slide song live for slide grant test later
    await w.getByText("zz Team Song", { exact: true }).first().click()
    await sleep(600)
    await w.locator("button.golive:visible").first().click()
    await sleep(1000)
    assert.match(await outputText(), /Slide one praise line/)

    // --- M5: Show page mounts bottom drawer (closed by default) for drag of media/themes/overlays ---
    await w.locator("button[data-tab='show'], nav button:has-text('Show'), .nav-tab:has-text('Show')").first().click()
    await sleep(600)
    const drawerVisible = await w.locator(".drawer, .bottom .bar").first().isVisible()
    assert.equal(drawerVisible, true, "M5: Show page must keep bottom drawer bar mounted for dragging media/themes/overlays")

    // --- C3: Typing "share" in AI Command uses the ONE chat-only Team gate and never overwrites remote password ---
    const remotePassBefore = JSON.parse(fs.readFileSync(path.join(P, "store/settings.json"), "utf8"))?.serverData?.remote?.password
    await cmdInput.fill("share")
    await cmdInput.press("Enter")
    await dock.locator("[data-testid='team-chat-access']").waitFor()

    const code = (await dock.locator("[data-testid='team-code']").innerText()).trim()
    assert.match(code, /^\d{6}$/, `Expected 6-digit team code, got: ${code}`)

    // Verify remote password in settings.json was NOT overwritten by the 6-digit team code
    await sleep(300)
    const remotePassAfter = JSON.parse(fs.readFileSync(path.join(P, "store/settings.json"), "utf8"))?.serverData?.remote?.password
    assert.equal(remotePassAfter, remotePassBefore, "C3: remote password must never be touched")
    assert.notEqual(remotePassAfter, code, "C3: remote password must not become the 6-digit team code")

    // C2 check: Dedicated Team server (47714) IS listening (separate from Stage server 47711)
    assert.equal(await portFree(TEAM_PORT), false, "C2: Dedicated Team server must be listening on TEAM_PORT")

    // Wait for web relay connection
    await w.waitForFunction(
        () => {
            const box = document.querySelector("[data-testid='team-web-box']")
            return box && box.getAttribute("data-url")?.includes("/remote/team#") && !!box.querySelector("img")
        },
        { timeout: 15000 }
    )
    const webUrl = await dock.locator("[data-testid='team-web-box']").getAttribute("data-url")
    const lanUrl = `http://127.0.0.1:${TEAM_PORT}/team`
    assert.ok(webUrl && webUrl.startsWith(`http://127.0.0.1:${RELAY_PORT}/remote/team#`), `Unexpected webUrl: ${webUrl}`)

    // --- H1: Leaving to Stage page and returning preserves active share state + End access button ---
    await w.locator("button[data-tab='stage'], nav button:has-text('Stage'), .nav-tab:has-text('Stage')").first().click()
    await sleep(600)
    await w.locator("button[data-tab='show'], nav button:has-text('Show'), .nav-tab:has-text('Show')").first().click()
    await sleep(600)
    await dock.locator("[data-testid='team-chat-access']").waitFor()
    assert.equal((await dock.locator("[data-testid='team-code']").innerText()).trim(), code, "H1: code must survive page switch")
    assert.equal(await dock.locator(".end-btn").isVisible(), true, "H1: End access button must survive page switch")

    // --- C2: Unauthenticated socket on Team server CANNOT receive or inject chat ---
    const unauthed = await openMobilePage(lanUrl)
    const probeResult = await unauthed.evaluate(() => {
        return new Promise((resolve) => {
            const s = window.io()
            const got = []
            s.on("TEAM", (m) => got.push(m))
            s.on("STAGE", (m) => got.push(m))
            s.on("connect", () => {
                s.emit("TEAM", { channel: "TEAM_MSG", data: { text: "injected without code" } })
                s.emit("STAGE", { channel: "CHAT_SEND", data: { sender: "Operator", text: "injected without code" } })
                setTimeout(() => {
                    s.disconnect()
                    resolve(got)
                }, 400)
            })
        })
    })
    assert.ok(probeResult.some((m) => m.channel === "TEAM_ERROR" && m.data?.reason === "unauthed"), "C2: unauthed TEAM_MSG must be rejected")
    assert.ok(!probeResult.some((m) => m.channel === "CHAT"), "C2: unauthed socket must never receive CHAT")
    assert.equal(await dock.locator(".team-feed", { hasText: "injected without code" }).count(), 0, "C2: unauthed message must never reach operator Team tab")

    // --- Two real clients (Sarah on LAN, David on Web relay) join with 6-digit code ---
    const sarah = await openMobilePage(lanUrl)
    await sarah.locator("#nameInput").fill("Sarah")
    await sarah.locator("#codeInput").fill(otherCode(code))
    await sarah.locator("#joinGate button[type='submit']").click()
    await sarah.locator("#joinError", { hasText: /Wrong code/ }).waitFor()

    await sarah.locator("#codeInput").fill(code)
    await sarah.locator("#joinGate button[type='submit']").click()
    await sarah.locator("#statusBadge", { hasText: /Connected · Sarah/ }).waitFor()

    const david = await openMobilePage(webUrl)
    await david.locator("#nameInput").fill("David")
    await david.locator("#joinGate button[type='submit']").click()
    await david.getByLabel("PIN", { exact: true }).fill(code)
    await david.getByRole("button", { name: "Connect" }).click()
    await david.locator("#statusBadge", { hasText: /Connected · David/ }).waitFor()

    // Bidirectional chat across Sarah, David, and Operator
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

    // --- C2 + R1 + R2 (stage isolation + operator merged view + API message to stage) ---
    const stageProbePage = await openMobilePage(`http://127.0.0.1:${PORTS.stage}/`)
    await stageProbePage.addScriptTag({ url: `http://127.0.0.1:${PORTS.stage}/socket.io/socket.io.js` })
    const stageProbe = await stageProbePage.evaluate(() => {
        return new Promise((resolve) => {
            const s = window.io()
            window.__mwStageSocket = s
            window.__mwStageChats = []
            s.on("STAGE", (m) => {
                if (m?.channel === "LAYOUTS" && Array.isArray(m.data) && m.data[0]?.id) {
                    s.emit("STAGE", { channel: "LAYOUT", data: { id: m.data[0].id } })
                }
                if (m?.channel === "CHAT") window.__mwStageChats.push(m.data)
            })
            s.on("connect", () => {
                s.emit("STAGE", { channel: "LAYOUTS" })
                setTimeout(() => {
                    s.emit("STAGE", { channel: "CHAT_SEND", data: { sender: "Drums", text: "need more monitor" } })
                    s.emit("STAGE", { channel: "CHAT_SEND", data: { sender: "Operator", text: "spoofed operator inject" } })
                    setTimeout(() => resolve(window.__mwStageChats), 500)
                }, 500)
            })
        })
    })
    const stageChatJson = JSON.stringify(stageProbe)
    assert.ok(!stageChatJson.includes("Got it, stand by"), "C2: Stage layout must NEVER receive operator team-only chat")
    assert.ok(!stageChatJson.includes("Mic 2 needs gain"), "C2: Stage layout must NEVER receive team phone chat")

    // R1 + LOW 1 & 2: Stage messages visible in operator Team tab as "Stage · Drums" and "Stage" (never "Operator"), and NEVER leaked to team phones
    await dock.locator(".team-feed .msg-row", { hasText: "need more monitor" }).waitFor()
    const drumsRowText = await dock.locator(".team-feed .msg-row", { hasText: "need more monitor" }).innerText()
    assert.match(drumsRowText, /Stage · Drums/, "LOW1: Stage sender must be formatted as 'Stage · <name>'")

    await dock.locator(".team-feed .msg-row", { hasText: "spoofed operator inject" }).waitFor()
    const spoofRowText = await dock.locator(".team-feed .msg-row", { hasText: "spoofed operator inject" }).innerText()
    assert.doesNotMatch(spoofRowText, /\bOperator\b/, "C2 + LOW2: Spoofed Operator sender must become 'Stage', never 'Operator'")
    assert.match(spoofRowText, /\bStage\b/)

    assert.equal(await sarah.locator("#feed", { hasText: "need more monitor" }).count(), 0, "C2: Stage-only chat must never leak to team phones")
    assert.equal(await sarah.locator("#feed", { hasText: "spoofed operator inject" }).count(), 0, "C2: Stage spoofed Operator message must never reach team phones")

    // R2: Real REST API send_chat_message reaches BOTH stage screen AND operator Team tab
    const API_PORT = 47715
    await w.evaluate((port) => window.api.send("MAIN", { channel: "WEBSOCKET_START", data: { port } }), API_PORT)
    await sleep(400)
    const apiRes = await fetch(`http://127.0.0.1:${API_PORT + 1}/`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "send_chat_message", sender: "Companion", text: "API stage ping" })
    })
    assert.equal(apiRes.status, 200, "R2: REST API send_chat_message must succeed")
    await dock.locator(".team-feed .msg-row", { hasText: "API stage ping" }).waitFor()
    await stageProbePage.waitForFunction(() => JSON.stringify(window.__mwStageChats || []).includes("API stage ping"), { timeout: 5000 })
    await stageProbePage.evaluate(() => window.__mwStageSocket?.disconnect())

    // Slide control hidden by default; operator grants Sarah -> advances slide -> revokes
    assert.equal(await sarah.locator("#slideControls").isVisible(), false)
    assert.equal(await david.locator("#slideControls").isVisible(), false)

    const sarahRow = dock.locator(".member-row[data-member='Sarah']")
    await sarahRow.waitFor()
    await sarahRow.locator("[data-testid='grant-slides-btn']").click()
    await sarahRow.locator("[data-testid='grant-slides-btn']", { hasText: "Slides: ON" }).waitFor()
    await sarah.locator("#slideControls").waitFor({ state: "visible" })
    assert.equal(await david.locator("#slideControls").isVisible(), false)

    await sarah.locator("#slideControls button[data-slide='next']").click()
    assert.match(await outputText(), /Slide two chorus line/)

    await sarahRow.locator("[data-testid='grant-slides-btn']").click()
    await sarahRow.locator("[data-testid='grant-slides-btn']", { hasText: "Slides: OFF" }).waitFor()
    await sarah.locator("#slideControls").waitFor({ state: "hidden" })

    // --- End access kicks both clients AND stops the dedicated Team server (C2) ---
    await dock.locator(".end-btn").click()
    await sarah.locator("#endedGate").waitFor({ state: "visible" })
    await david.getByText(/Web access was turned off|Access ended/).first().waitFor()
    await sleep(400)
    assert.equal(await portFree(TEAM_PORT), true, "C2: End access must stop the Team server it started")

    // --- Wrong-code lockout (5 wrong tries locks out even the right code) ---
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
    await intruder.locator("#codeInput").fill(code2)
    await intruder.locator("#joinGate button[type='submit']").click()
    await intruder.locator("#joinError", { hasText: /Too many wrong codes/ }).waitFor()

    await dock.locator(".end-btn").click()
    await sleep(300)
    assert.equal(await portFree(TEAM_PORT), true, "C2: Team server stopped after second End access")
})
