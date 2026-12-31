import { describe, expect, it } from "vitest"
import { ALLOWED_AI_COMMANDS, generateSixDigitCode, parseLocalCommand, validateAiCommand } from "./commandParser"

describe("parseLocalCommand (English & Tagalog, zero LLM)", () => {
    it("parses slide navigation and screen controls in English and Tagalog", () => {
        expect(parseLocalCommand("next")).toEqual({ type: "next_slide" })
        expect(parseLocalCommand("susunod")).toEqual({ type: "next_slide" })
        expect(parseLocalCommand("back")).toEqual({ type: "previous_slide" })
        expect(parseLocalCommand("balik")).toEqual({ type: "previous_slide" })
        expect(parseLocalCommand("black")).toEqual({ type: "black" })
        expect(parseLocalCommand("itim")).toEqual({ type: "black" })
        expect(parseLocalCommand("clear")).toEqual({ type: "clear" })
        expect(parseLocalCommand("linisin")).toEqual({ type: "clear" })
        expect(parseLocalCommand("share")).toEqual({ type: "share_team" })
        expect(parseLocalCommand("share to team")).toEqual({ type: "share_team" })
        expect(parseLocalCommand("ibahagi")).toEqual({ type: "share_team" })
    })

    it("generates a 6-digit team access code", () => {
        expect(generateSixDigitCode(() => 42)).toBe("000042")
        expect(generateSixDigitCode()).toMatch(/^\d{6}$/)
    })

    it("parses countdown in minutes and seconds", () => {
        expect(parseLocalCommand("countdown 5")).toEqual({ type: "start_countdown", seconds: 300, label: "5 min" })
        expect(parseLocalCommand("timer 10 min")).toEqual({ type: "start_countdown", seconds: 600, label: "10 min" })
        expect(parseLocalCommand("bilang 30s")).toEqual({ type: "start_countdown", seconds: 30, label: "30s" })
    })

    it("parses song open commands as preview_song (never auto-live)", () => {
        expect(parseLocalCommand("open Amazing Grace")).toEqual({ type: "preview_song", query: "Amazing Grace" })
        expect(parseLocalCommand("buksan Dakilang Katapatan")).toEqual({ type: "preview_song", query: "Dakilang Katapatan" })
    })

    it("parses English and Tagalog Bible references as preview_verse", () => {
        const en = parseLocalCommand("John 3:16")
        expect(en?.type).toBe("preview_verse")
        if (en?.type === "preview_verse") expect(en.reference).toBe("John 3:16")

        const tl = parseLocalCommand("Juan 3:16")
        expect(tl?.type).toBe("preview_verse")
        if (tl?.type === "preview_verse") expect(tl.chapter).toBe(3)
    })

    it("returns null for complex natural-language requests", () => {
        expect(parseLocalCommand("find a worship song about grace and mercy")).toBeNull()
    })
})

describe("validateAiCommand allow-list", () => {
    it("allows safe commands on the allow-list", () => {
        expect(ALLOWED_AI_COMMANDS.has("next_slide")).toBe(true)
        expect(validateAiCommand({ action: "next_slide", reply: "Advancing slide." }).ok).toBe(true)
        expect(validateAiCommand({ action: "preview_song", args: { query: "Doxology" }, reply: "Previewing Doxology." })).toMatchObject({
            ok: true,
            command: { type: "preview_song", query: "Doxology" }
        })
        expect(validateAiCommand({ action: "start_countdown", args: { seconds: 300 }, reply: "Starting 5 min countdown." })).toMatchObject({
            ok: true,
            command: { type: "start_countdown", seconds: 300 }
        })
    })

    it("blocks delete, settings, close, go_live, and arbitrary actions (H3)", () => {
        expect(ALLOWED_AI_COMMANDS.has("go_live" as any)).toBe(false)
        for (const bad of ["go_live", "delete_show", "delete_project", "settings", "update_settings", "close", "send_rest_command", "exec_shell"]) {
            const res = validateAiCommand({ action: bad, reply: "Doing it." })
            expect(res.ok).toBe(false)
            expect(res.command).toBeUndefined()
        }
    })

    it("C1: CommandChatbox never calls set_next_slide_timer and previews countdown before starting real timer", async () => {
        const fs = await import("node:fs")
        const src = fs.readFileSync("src/frontend/ai/components/CommandChatbox.svelte", "utf8")
        expect(src).not.toContain("set_next_slide_timer")
        expect(src).toContain("startRealCountdown")
        expect(src).toContain("activeTimers.update")
    })

    it("rejects out-of-range countdown or invalid verse reference", () => {
        expect(validateAiCommand({ action: "start_countdown", args: { seconds: 999999 }, reply: "ok" }).ok).toBe(false)
        expect(validateAiCommand({ action: "preview_verse", args: { reference: "not a verse" }, reply: "ok" }).ok).toBe(false)
    })

    it("parses plain Taglish & English local navigation/undo/save/logo commands with zero AI tokens (0.9.30)", () => {
        expect(parseLocalCommand("chord book")).toEqual({ type: "open_popup", popup: "chord_book" })
        expect(parseLocalCommand("buksan ang chord book")).toEqual({ type: "open_popup", popup: "chord_book" })
        expect(parseLocalCommand("open settings")).toEqual({ type: "open_page", page: "settings" })
        expect(parseLocalCommand("ibalik")).toEqual({ type: "undo" })
        expect(parseLocalCommand("redo")).toEqual({ type: "redo" })
        expect(parseLocalCommand("i-save")).toEqual({ type: "save" })
        expect(parseLocalCommand("logo")).toEqual({ type: "logo" })
    })
})
