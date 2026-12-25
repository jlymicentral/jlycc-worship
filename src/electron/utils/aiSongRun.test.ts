import { EventEmitter } from "events"
import { afterEach, describe, expect, it, vi } from "vitest"

const m = vi.hoisted(() => ({ calls: [] as any[], done: null as any, stdin: null as any, killed: [] as any[] }))
vi.mock("child_process", () => {
    const execFile = (file: string, args: string[], options: any, done: any) => {
        if (file === "taskkill") return m.killed.push(args)
        m.calls.push({ file, args, options })
        m.done = done
        m.stdin = Object.assign(new EventEmitter(), { end: () => {} })
        return { pid: 42, stdin: m.stdin, kill: () => m.killed.push("kill") }
    }
    return { execFile, default: { execFile } }
})

import { findSong, parseSong, songArgs } from "./aiSong"

const out = (song: object) => JSON.stringify({ result: JSON.stringify(song) })
const platform = process.platform
afterEach(() => {
    vi.useRealTimers()
    Object.defineProperty(process, "platform", { value: platform })
    m.calls.length = 0
    m.killed.length = 0
})

describe("running Claude", () => {
    it("caps the turns", () => expect(songArgs()[songArgs().indexOf("--max-turns") + 1]).toBe("6"))

    it("quotes every argument for a .cmd shim and refuses a path cmd.exe would expand", async () => {
        void findSong("C:\\npm\\claude.cmd", "q")
        expect(m.calls[0].file).toBe('"C:\\npm\\claude.cmd"')
        expect(m.calls[0].args).toContain('"WebSearch,WebFetch"')
        expect(m.calls[0].args.every((a: string) => a.startsWith('"'))).toBe(true)
        expect(await findSong("C:\\%x%\\claude.cmd", "q")).toHaveProperty("error")
        expect(m.calls).toHaveLength(1)
    })

    it("survives a broken stdin pipe", () => {
        void findSong("/usr/bin/claude", "q")
        expect(() => m.stdin.emit("error", new Error("EPIPE"))).not.toThrow()
    })

    it("ends the whole process tree on Windows when it takes too long", async () => {
        vi.useFakeTimers()
        Object.defineProperty(process, "platform", { value: "win32" })
        const search = findSong("C:\\npm\\claude.cmd", "q")
        await vi.advanceTimersByTimeAsync(180001)
        expect(m.killed).toContainEqual(["/pid", "42", "/T", "/F"])
        m.done(new Error("killed"), "")
        expect(await search).toHaveProperty("error")
    })

    it("accepts only non-empty strings, with a length cap", () => {
        const song = { title: "T", artist: "A", lyrics: "one", source: "https://example.org/x" }
        for (const bad of [{ title: {} }, { title: "   " }, { lyrics: ["one"] }, { source: ["https://example.org/x"] }, { source: "https://example.org/" + "a".repeat(3000) }]) expect(parseSong(out({ ...song, ...bad }))).toHaveProperty("error")
        expect(parseSong(out({ ...song, artist: {} }))).toMatchObject({ artist: "" })
    })
})
