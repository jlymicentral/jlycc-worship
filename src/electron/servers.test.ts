import fs from "fs"
import net from "net"
import { afterAll, describe, expect, it, vi } from "vitest"

vi.mock("electron", () => ({ ipcMain: { on: () => {} } }))
vi.mock("./index", () => ({ toApp: () => {} }))
vi.mock("./audio/nowPlaying", () => ({ getNowPlayingMediaPath: () => "" }))
vi.mock("./data/bonjour", () => ({ publishPort: () => {}, unpublishPorts: () => {} }))
vi.mock("./utils/files", () => ({ doesPathExist: () => false }))

import { closeServers, startServers } from "./servers"

const ports = { remote: 47510, stage: 47511, controller: 47512, output_stream: 47513 }
const request = (on: string[]) => ({ ports, max: 10, data: {}, disabled: Object.fromEntries(Object.keys(ports).map((id) => [id, !on.includes(id)])) })
const connect = (port: number) =>
    new Promise<net.Socket>((resolve, reject) => {
        const socket = net.connect(port, "127.0.0.1", () => resolve(socket))
        socket.on("error", reject)
    })
const isUp = (port: number) =>
    connect(port).then(
        (socket) => (socket.destroy(), true),
        () => false
    )
const up = async () => (await Promise.all(Object.values(ports).map(isUp))).map((is, i) => (is ? Object.keys(ports)[i] : "")).filter(Boolean)
const settle = () => new Promise((resolve) => setTimeout(resolve, 200))

describe("web servers", () => {
    afterAll(async () => {
        await closeServers()
    })

    it("serves the now-playing cover only to the stage page, which is its one reader", () => {
        const source = fs.readFileSync("src/electron/servers.ts", "utf8")
        expect(source.match(/app\.get\("\/nowplayingcover"/g)).toHaveLength(1)
        // inside the STAGE block: nothing closes it between the condition and the route
        expect(source).toMatch(/if \(id === "STAGE"\) \{\n( {8}.*\n)*? {8}app\.get\("\/nowplayingcover"/)
    })

    it.each([
        ["an idle connection", ""],
        ["a half-sent request", "GET / HTTP/1.1\r\n"]
    ])(
        "switches while a device holds %s",
        async (_name, sent) => {
            await startServers(request(["remote", "stage"]))
            await settle()
            const held = await connect(ports.remote)
            const dropped = new Promise((resolve) => held.once("close", resolve))
            if (sent) held.write(sent)
            await settle()

            await startServers(request(["remote", "stage", "controller"]))
            await settle()
            expect(await up()).toEqual(["remote", "stage", "controller"])
            await dropped
        },
        3000
    )

    it("ends in the last requested state when switches arrive during a restart", async () => {
        await startServers(request(["remote"]))
        await Promise.all([startServers(request(["remote", "controller"])), startServers(request(["remote", "stage", "controller"])), startServers(request(["remote", "stage"]))])
        await settle()
        expect(await up()).toEqual(["remote", "stage"])
    }, 3000)

    it("stays stopped when stop follows a start that is still running", async () => {
        const starting = startServers(request(["remote", "stage"]))
        await closeServers()
        await starting
        await settle()
        expect(await up()).toEqual([])
    }, 3000)
})
