import { describe, expect, it } from "vitest"
import { parseSong, songArgs } from "./aiSong"

const out = (result: string) => JSON.stringify({ type: "result", result })

describe("Claude song search", () => {
    it("can only search and read the web: no MCP, no files, no shell", () => {
        const args = songArgs()
        expect(args).toContain("--strict-mcp-config")
        expect(args).toContain("--safe-mode")
        expect(args[args.indexOf("--tools") + 1]).toBe("WebSearch,WebFetch")
        expect(args.join(" ")).not.toMatch(/Bash|Write|Edit|dangerously|mcp-config [^-]/)
    })

    it("accepts a song only with lyrics and a web source", () => {
        const song = { title: "T", artist: "A", lyrics: "one\ntwo", source: "https://example.org/x" }
        expect(parseSong(out("```json\n" + JSON.stringify(song) + "\n```"))).toEqual(song)
        expect(parseSong(out(JSON.stringify({ ...song, source: "file:///etc/passwd" })))).toHaveProperty("error")
        expect(parseSong(out(JSON.stringify({ ...song, lyrics: "" })))).toHaveProperty("error")
        expect(parseSong(out('{"error":"not found"}'))).toEqual({ error: "not found" })
        expect(parseSong(out("I cannot do that"))).toHaveProperty("error")
        expect(parseSong("garbage")).toHaveProperty("error")
    })
})
