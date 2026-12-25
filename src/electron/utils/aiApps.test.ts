import dgram from "dgram"
import fs from "fs"
import OSC from "osc-js"
import os from "os"
import path from "path"
import { afterAll, describe, expect, it, vi } from "vitest"

const sent = vi.hoisted(() => [] as any[])
vi.mock("../IPC/main", () => ({ sendToMain: (_id: string, data: any) => sent.push(data), requestToMain: async () => ({}) }))

import { AiApps, SETUP_ACTIONS, aiApps, aiName } from "./aiApps"
import { startWebSocketAndRest, stopApiListener } from "./api"

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "aiapps-"))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))
const dir = (name: string) => {
    fs.mkdirSync(path.join(tmp, name), { recursive: true })
    return path.join(tmp, name)
}

const src = fs.readFileSync(path.join(__dirname, "../../frontend/components/actions/api.ts"), "utf8")
const block = src.slice(src.indexOf("export const API_ACTIONS = {"), src.indexOf("/// RECEIVER / SENDER ///"))
const actions = [...block.matchAll(/^\s+([a-z][a-z0-9_]*)\s*:\s*\(/gm)].map((m) => m[1])

describe("AI app rule", () => {
    it("lets a second AI set up, but never touch the screens, for every command in the app", () => {
        const apps = new AiApps()
        expect(apps.check("first", "next_slide")).toBe("holder")
        expect(actions.length).toBeGreaterThan(150)
        for (const action of SETUP_ACTIONS) expect(actions).toContain(action)
        // every get_ command in the app is classified: a new one must be added on purpose
        for (const action of actions.filter((a) => a.startsWith("get_"))) expect(SETUP_ACTIONS).toContain(action)
        for (const action of [...actions, "brand_new_command", "get_brand_new"]) {
            const answer = apps.check("second", action)
            if (SETUP_ACTIONS.has(action)) expect(answer).toBe("setup")
            else expect(answer).toHaveProperty("refused")
        }
        for (const action of ["next_slide", "show_bible", "set_output", "set_stage_message", "autopilot_set", "run_action", "delete_show", "set_show"]) expect(SETUP_ACTIONS.has(action)).toBe(false)
    })

    it("switching an app off stops everything it asks, and control never moves by itself", () => {
        const apps = new AiApps()
        apps.check("first", "next_slide")
        apps.check("second", "get_status")
        apps.set("first", { enabled: false })
        expect(apps.check("first", "get_status")).toHaveProperty("refused")
        expect(apps.check("second", "next_slide")).toHaveProperty("refused")
        apps.set("second", { control: true })
        expect(apps.check("second", "next_slide")).toBe("holder")
        apps.set("first", { enabled: true })
        expect(apps.check("first", "next_slide")).toHaveProperty("refused")
    })

    it("remembers the choice after a restart, and gives nobody control if the file is damaged", () => {
        const folder = dir("saved")
        const apps = new AiApps()
        apps.open(folder)
        apps.check("first", "next_slide")
        apps.set("first", { enabled: false })
        const again = new AiApps()
        again.open(folder)
        expect(again.list()).toMatchObject([{ name: "first", enabled: false, control: false }])

        const bad = dir("damaged")
        fs.writeFileSync(path.join(bad, "ai-apps.json"), "{oops")
        const broken = new AiApps()
        broken.open(bad)
        expect(broken.check("first", "next_slide")).toHaveProperty("refused")
    })

    it("does not let made-up names fill the list", () => {
        const apps = new AiApps()
        for (let i = 0; i < 40; i++) apps.check(`app ${i}`, "get_status")
        expect(apps.list()).toHaveLength(20)
        expect(apps.check("one more", "get_status")).toHaveProperty("refused")
    })

    it("treats only marked clients as AI", () => {
        expect(aiName({ authorization: "Bearer x" }, { action: "next_slide" })).toBeNull()
        expect(aiName({ "x-myworship-ai": "claude-ai" }, {})).toBe("claude-ai")
        expect(aiName({}, { aiClient: "  bot\u00e9\n " })).toBe("bot")
        expect(aiName({ "x-myworship-ai": "" }, {})).toBe("AI app")
        // the name fixed at connect time wins over what a single message claims
        const src = fs.readFileSync(path.join(__dirname, "api.ts"), "utf8")
        expect(src).toContain("aiName(socket.handshake.headers, socket.handshake.auth, parsedData)")
    })
})

describe("over REST", () => {
    const port = 20000 + Math.floor(Math.random() * 20000)
    const post = (body: object, ai?: string) => fetch(`http://127.0.0.1:${port + 1}/`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer pw", ...(ai ? { "x-myworship-ai": ai } : {}) }, body: JSON.stringify(body) })

    it("refuses the second AI with 403 and leaves Companion-style callers alone", async () => {
        startWebSocketAndRest({ port, password: "pw" })
        await new Promise((r) => setTimeout(r, 100))
        try {
            expect((await post({ action: "next_slide" }, "first")).status).toBe(204)
            const denied = await post({ action: "next_slide", aiRole: "holder" }, "second")
            expect(denied.status).toBe(403)
            expect((await denied.json()).error).toContain("live control")
            expect((await post({ action: "create_project", name: "Sunday" }, "second")).status).toBe(204)
            expect((await post({ action: "next_slide", aiRole: "setup" })).status).toBe(204)
            expect(sent.map((d) => [d.action, d.aiRole])).toEqual([
                ["next_slide", "holder"],
                ["create_project", "setup"],
                ["next_slide", undefined]
            ])
            expect(aiApps.list().map((a) => a.name)).toEqual(["first", "second"])
        } finally {
            stopApiListener()
        }
    })
})

describe("over OSC", () => {
    const port = 20000 + Math.floor(Math.random() * 20000)

    it("answers a refused AI instead of throwing", async () => {
        const replies: any[] = []
        const send = vi.spyOn(OSC.prototype, "send").mockImplementation((packet: any) => replies.push(packet))
        aiApps.check("first", "next_slide")
        startWebSocketAndRest({ port, password: "pw" })
        const client = dgram.createSocket("udp4")
        try {
            await new Promise((r) => setTimeout(r, 100))
            const packet = new OSC.Message("/myworship/next_slide", JSON.stringify({ password: "pw", aiClient: "second" })).pack()
            client.send(Buffer.from(packet), port, "127.0.0.1")
            await vi.waitFor(() => expect(replies).toHaveLength(1))
            expect(replies[0].args[0]).toContain("live control")
        } finally {
            client.close()
            send.mockRestore()
            stopApiListener()
        }
    })
})
