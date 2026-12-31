import { readFileSync } from "fs"
import { resolve } from "path"
import { describe, expect, it } from "vitest"
import { ASSISTANT_SCHEMA, assistantSystemPrompt, buildAssistantPrompt, findByName, lyricsFromOperator, matchSongsInText, parseFindSongRequest, planFromReply, recentOperatorText, resolveFollowUpFindSong, type AssistantContext, type ChatTurn } from "./assistantPlan"

const ctx: AssistantContext = {
    bibles: [{ id: "web", name: "World English Bible" }],
    mics: [{ id: "m1", name: "USB Audio Mixer" }],
    displays: [
        { id: "1", name: "1920x1040, built-in" },
        { id: "2", name: "1920x1080" }
    ],
    themes: [{ id: "t1", name: "Sunday Blue" }],
    services: [{ id: "p1", name: "Sunday Service" }],
    songs: [
        { id: "s1", name: "Lantern Road" },
        { id: "s2", name: "Lantern Field" }
    ],
    listenMode: "off"
}
const typed = "gawa ka ng kanta na Paper Boats\n[Verse]\nPaper boats on a quiet stream\nCarry the morning home"
// stands in for the model's answer
const reply = (actions: any[]) => ({ reply: "Sige.", actions })

describe("assistant plan", () => {
    it("turns a model answer into labelled steps without running anything", () => {
        const plan = planFromReply(
            reply([
                { tool: "set_bible", name: "world english" },
                { tool: "set_display", value: 2 },
                { tool: "set_mic", name: "usb" },
                { tool: "set_mic_gain", value: 6 },
                { tool: "set_listen_mode", name: "auto" },
                { tool: "set_default_theme", name: "Sunday Blue" },
                {
                    tool: "create_song",
                    name: "Paper Boats",
                    text: "[Verse]\nPaper boats on a quiet stream\nCarry the morning home"
                },
                {
                    tool: "build_service",
                    name: "sunday service",
                    items: ["Paper Boats", "lantern road", "Nope"]
                }
            ]),
            ctx,
            typed
        )
        expect(plan.steps.map((s) => s.op)).toEqual(["bible", "display", "mic", "gain", "listen", "default_theme", "create_song", "service"])
        expect(plan.steps.at(-1)).toMatchObject({
            name: "Sunday Service",
            songs: ["Paper Boats", "Lantern Road"]
        })
        expect(plan.steps[4].label).toContain("by themselves")
        expect(plan.skipped).toEqual(['Song "Nope" was not found.'])
    })

    it("puts a blank line before each section header", () => {
        const plan = planFromReply(reply([{ tool: "create_song", name: "Paper Boats", text: "[Verse]\nPaper boats on a quiet stream\n[Chorus]\nCarry the morning home" }]), ctx, typed)
        expect(plan.steps[0]).toMatchObject({ lyrics: "[Verse]\nPaper boats on a quiet stream\n\n[Chorus]\nCarry the morning home" })
    })

    it("blocks tools and values outside the list", () => {
        const plan = planFromReply(reply([{ tool: "delete_show", name: "Lantern Road" }, { tool: "set_api_key", text: "x" }, { tool: "set_mic_gain", value: 90 }, { tool: "set_display", value: 7 }, { tool: "set_listen_mode", name: "loud" }, {}]), ctx, typed)
        expect(plan.steps).toEqual([])
        expect(plan.skipped).toHaveLength(6)
    })

    it("never lets the model write lyrics or overwrite a song", () => {
        const invented = planFromReply(
            reply([
                {
                    tool: "create_song",
                    name: "New One",
                    text: "Words the operator never typed"
                }
            ]),
            ctx,
            typed
        )
        const taken = planFromReply(
            reply([
                {
                    tool: "create_song",
                    name: "lantern road",
                    text: "Carry the morning home"
                }
            ]),
            ctx,
            typed
        )
        expect([...invented.steps, ...taken.steps]).toEqual([])
        expect(lyricsFromOperator("[Chorus]", typed)).toBe(false)
    })

    it("keeps live commands for Apply and previews for Enter", () => {
        const plan = planFromReply(reply([{ tool: "next_slide" }, { tool: "preview_verse", name: "John 3:16" }]), ctx, "")
        expect(plan.steps).toMatchObject([{ op: "command", command: { type: "next_slide" } }])
        expect(plan.previews).toMatchObject([{ type: "preview_verse" }])
    })

    it("does not guess between two songs, and survives junk", () => {
        expect(findByName(ctx.songs, "lantern")).toBeNull()
        expect(planFromReply(null, ctx, "")).toEqual({
            reply: "",
            steps: [],
            previews: [],
            skipped: []
        })
    })

    it("sends names only, never song titles, and a strict schema", () => {
        const prompt = assistantSystemPrompt(ctx)
        expect(prompt).toContain("USB Audio Mixer")
        expect(prompt).not.toContain("Lantern")
        expect(ASSISTANT_SCHEMA.properties.actions.items.additionalProperties).toBe(false)
    })

    it("routes single-line new-song requests without lyrics to find_song, keeping pasted lyrics on create_song (0.9.29)", () => {
        expect(parseFindSongRequest("gawa ka ng new song Rock of Ages")).toBe("Rock of Ages")
        expect(parseFindSongRequest("gawa ka ng kanta na Goodness of God")).toBe("Goodness of God")
        expect(parseFindSongRequest('make a new song "Oceans"')).toBe("Oceans")
        expect(parseFindSongRequest("find song Amazing Grace?")).toBe("Amazing Grace")
        expect(parseFindSongRequest("hanap ng kanta Dakila Ka")).toBe("Dakila Ka")
        // Multi-line message with pasted lyrics MUST NOT hijack create_song
        expect(parseFindSongRequest(typed)).toBeNull()
        expect(parseFindSongRequest("gawa ka ng new song Rock of Ages\n[Verse]\nRock of Ages cleft for me")).toBeNull()
        expect(parseFindSongRequest("next slide")).toBeNull()
        // QA 0929 #1: service/list/theme/line-up requests must stay on AI planner
        for (const plannerReq of [
            "add song Rock of Ages to Sunday service",
            "create a song service for Sunday with Rock of Ages and Oceans",
            "gawa ka ng song list para sa Sunday",
            "new song theme Blue"
        ]) {
            expect(parseFindSongRequest(plannerReq), plannerReq).toBeNull()
        }

        // QA 0929 #2 & #3: no-key message points to New song > Write or paste (not chat), and LiveChatDock keeps CommandChatbox mounted
        const chatSrc = readFileSync(resolve(__dirname, "../components/CommandChatbox.svelte"), "utf8")
        expect(chatSrc).toContain("New song > Write or paste")
        expect(chatSrc).not.toContain("paste the lyrics here in chat")
        const dockSrc = readFileSync(resolve(__dirname, "../../components/chat/LiveChatDock.svelte"), "utf8")
        expect(dockSrc).toContain('class:hidden={$liveDockTab !== "ai"}')
        expect(dockSrc).toContain("<CommandChatbox />")

        // (a) Local song matching: sends ONLY matched song titles, never the full library
        expect(matchSongsInText(ctx.songs, "lagyan mo ng theme na Sunday Blue ang Lantern Road").map((s) => s.name)).toEqual(["Lantern Road"])
        const withMatch = assistantSystemPrompt(ctx, "lagyan mo ng theme na Sunday Blue ang Lantern Road")
        expect(withMatch).toContain('"matchedSongs":["Lantern Road"]')
        expect(withMatch).not.toContain("Lantern Field")

        // Model-emitted find_song tool sets plan.findSong and blocks duplicates
        const found = planFromReply(reply([{ tool: "find_song", name: "Rock of Ages" }]), ctx, "pwede ba hanapin Rock of Ages")
        expect(found.findSong).toBe("Rock of Ages")
        expect(found.steps).toEqual([])

        const dup = planFromReply(reply([{ tool: "find_song", name: "Lantern Road" }]), ctx, "find song Lantern Road")
        expect(dup.findSong).toBeUndefined()
        expect(dup.skipped).toEqual(['"Lantern Road" is already in the library. It was not changed.'])
    })

    it("covers every registered app tool with correct risk tiers and blocks forbidden/credential actions (0.9.30)", () => {
        const fullCtx: AssistantContext = {
            ...ctx,
            stageLayouts: [{ id: "st1", name: "Band Monitor" }],
            overlays: [{ id: "ov1", name: "Lower Third" }],
            timers: [{ id: "tm1", name: "Pre-Service" }],
            uiThemes: [{ id: "th1", name: "Dark" }]
        }

        const normalActions = [
            { tool: "open_page", name: "stage" },
            { tool: "open_tab", name: "scripture" },
            { tool: "open_popup", name: "chord_book" },
            { tool: "open_settings", name: "audio" },
            { tool: "save_app" },
            { tool: "open_chord_book", name: "Lantern Road" },
            { tool: "open_song_style", name: "Lantern Road" },
            { tool: "open_service", name: "Sunday Service" },
            { tool: "create_timer", name: "Offerings", value: 180 },
            { tool: "set_ui_theme", name: "Dark" },
            { tool: "set_language", name: "tl" }
        ]
        const normalPlan = planFromReply(reply(normalActions), fullCtx, "")
        expect(normalPlan.skipped).toEqual([])
        expect(normalPlan.steps).toHaveLength(normalActions.length)
        expect(normalPlan.steps.every((s) => s.risk === "normal")).toBe(true)

        const highActions = [
            { tool: "set_song_theme", name: "Lantern Road", theme: "Sunday Blue" },
            { tool: "transpose_song", name: "Lantern Road", value: 2 },
            { tool: "rename_song", name: "Lantern Road", text: "Lantern Way" },
            { tool: "lock_song", name: "Lantern Road", on: true },
            { tool: "delete_song", name: "Lantern Road" },
            { tool: "remove_from_service", name: "Sunday Service", text: "Lantern Road" },
            { tool: "delete_service", name: "Sunday Service" },
            { tool: "export_service", name: "Sunday Service" },
            { tool: "set_display", value: 2 },
            { tool: "set_output", on: true },
            { tool: "set_listen_mode", name: "auto" },
            { tool: "next_slide" },
            { tool: "previous_slide" },
            { tool: "black" },
            { tool: "toggle_logo" },
            { tool: "clear" },
            { tool: "clear_slide" },
            { tool: "clear_background" },
            { tool: "clear_overlays" },
            { tool: "clear_audio" },
            { tool: "clear_timers" },
            { tool: "restore_output" },
            { tool: "lock_output", on: true },
            { tool: "go_live_song", name: "Lantern Road" },
            { tool: "go_live_verse", name: "John 3:16" },
            { tool: "set_stage_layout", name: "Band Monitor" },
            { tool: "set_stage_message", text: "5 minutes" },
            { tool: "toggle_server", name: "stage", on: true },
            { tool: "share_team" },
            { tool: "toggle_overlay", name: "Lower Third" },
            { tool: "timer_action", name: "Pre-Service", text: "start" },
            { tool: "recording", on: true },
            { tool: "streaming", on: false }
        ]
        for (const batch of [highActions.slice(0, 20), highActions.slice(20)]) {
            const highPlan = planFromReply(reply(batch), fullCtx, "")
            expect(highPlan.skipped).toEqual([])
            expect(highPlan.steps).toHaveLength(batch.length)
            expect(highPlan.steps.every((s) => s.risk === "high" && Boolean(s.target))).toBe(true)
        }

        // Forbidden / unsafe actions must be rejected (including undo/redo as model tools)
        const blocked = planFromReply(
            reply([
                { tool: "undo" },
                { tool: "redo" },
                { tool: "lock_output", on: false },
                { tool: "set_api_key", text: "sk-123" },
                { tool: "set_password", text: "abc" },
                { tool: "reset_all" },
                { tool: "close" },
                { tool: "open_popup", name: "reset_all" },
                { tool: "open_popup", name: "cloud_s3" },
                { tool: "toggle_server", name: "ssh", on: true }
            ]),
            fullCtx,
            ""
        )
        expect(blocked.steps).toEqual([])
        expect(blocked.skipped).toHaveLength(10)

        // System prompt forbids asking for theme on create_song and forbids credentials
        const prompt = assistantSystemPrompt(fullCtx)
        expect(prompt).toContain("NEVER stop to ask which theme")
        expect(prompt).toContain("NEVER read, change, or expose API keys")
    })

    it("keeps bounded recent turns, strips secrets, resolves follow-ups ('search it'/'rearch it'), and never auto-approves high-risk (0.9.30c)", () => {
        const turns: ChatTurn[] = [
            { from: "you", text: "gawa ka ng kanta na Paper Boats\n[Verse]\nPaper boats on a quiet stream\nCarry the morning home" },
            { from: "ai", text: "Anong theme ang gusto mo? Key sk-ant-api03-secret1234567890" }
        ]
        const builtPrompt = buildAssistantPrompt("default theme lang", turns)
        expect(builtPrompt).toContain("Operator: gawa ka ng kanta na Paper Boats")
        expect(builtPrompt).toContain("Current operator message:\ndefault theme lang")
        expect(builtPrompt).not.toContain("sk-ant-api03-secret1234567890")
        expect(builtPrompt).toContain("never auto-confirm")

        // Bounds history to last 6 turns
        const many: ChatTurn[] = Array.from({ length: 12 }, (_, i) => ({ from: i % 2 === 0 ? "you" : "ai", text: `turn-${i}` }))
        const bounded = buildAssistantPrompt("now", many)
        expect(bounded).not.toContain("turn-0")
        expect(bounded).toContain("turn-11")

        // Multi-turn create_song: lyrics pasted in Turn 1 stay verifiable when Turn 2 answers "default theme lang"
        const opText = recentOperatorText("default theme lang", turns)
        const songPlan = planFromReply(reply([{ tool: "create_song", name: "Paper Boats", text: "[Verse]\nPaper boats on a quiet stream\nCarry the morning home" }]), ctx, opText)
        expect(songPlan.steps).toHaveLength(1)

        // Assistant text NEVER counts as operator-typed lyrics
        const fromAiOnly = recentOperatorText("save it", [{ from: "ai", text: "Invented verse line" }])
        expect(lyricsFromOperator("Invented verse line", fromAiOnly)).toBe(false)

        // Follow-up "search it" / "rearch it" / "hanapin mo" resolves the previous song title
        expect(resolveFollowUpFindSong("rearch it", [{ from: "you", text: "gawa ka ng new song Amazing Grace" }])).toBe("Amazing Grace")
        expect(resolveFollowUpFindSong("search it", [{ from: "ai", text: 'Could not find "Rock of Ages".' }])).toBe("Rock of Ages")
        expect(resolveFollowUpFindSong("hanapin mo", [{ from: "you", text: "find song Goodness of God" }])).toBe("Goodness of God")
        expect(resolveFollowUpFindSong("next slide", [{ from: "you", text: "find song Rock of Ages" }])).toBeNull()

        // install-0930 #2c: "wag mo muna hanapin, <title>" then "search it" must use the last mentioned title
        const deferredHist = [
            { from: "you" as const, text: "hanapin mo All the Way My Savior Leads Me" },
            { from: "ai" as const, text: 'Searching for "All the Way My Savior Leads Me"...' },
            { from: "you" as const, text: "wag mo muna hanapin, I Need Thee Every Hour" },
            { from: "ai" as const, text: "Sige, hindi muna." }
        ]
        expect(resolveFollowUpFindSong("search it", deferredHist)).toBe("I Need Thee Every Hour")
        expect(resolveFollowUpFindSong("hanapin mo na", deferredHist)).toBe("I Need Thee Every Hour")
        expect(
            resolveFollowUpFindSong("search it", [
                { from: "you", text: "find Amazing Grace" },
                { from: "you", text: "don't search yet: How Great Thou Art" }
            ])
        ).toBe("How Great Thou Art")

        // Multi-turn song matching: song named in prior turn is still matched when answering follow-up
        const sys = assistantSystemPrompt(ctx, "Sunday Blue", [{ from: "you", text: "lagyan mo ng theme ang Lantern Road" }])
        expect(sys).toContain('"matchedSongs":["Lantern Road"]')
        expect(sys).not.toContain("Lantern Field")

        // History never auto-approves high-risk actions (still returns risk: "high" requiring 2x confirm)
        const delPlan = planFromReply(reply([{ tool: "delete_song", name: "Lantern Road" }]), ctx, recentOperatorText("yes delete it", [{ from: "ai", text: "Delete Lantern Road?" }]))
        expect(delPlan.steps[0]).toMatchObject({ op: "delete_song", risk: "high", target: "Lantern Road" })

        // qa-0930b #1: rename_song rejects a target name that already exists
        const dupRename = planFromReply(reply([{ tool: "rename_song", name: "Lantern Road", text: "Lantern Field" }]), ctx, "")
        expect(dupRename.steps).toEqual([])
        expect(dupRename.skipped).toEqual(['"Lantern Field" already exists. Choose a different name.'])

        // qa-0930d #1: multi-line pasted lyrics in an earlier operator turn are NEVER truncated at 600 chars
        const thirtyLines = Array.from({ length: 30 }, (_, i) => `Praise the Lord forevermore line number ${i + 1}`).join("\n")
        expect(thirtyLines.length).toBeGreaterThan(1100)
        const promptWithLyrics = buildAssistantPrompt("title is Endless Praise", [{ from: "you", text: thirtyLines }])
        expect(promptWithLyrics).toContain("line number 1")
        expect(promptWithLyrics).toContain("line number 30")
        const fullSongPlan = planFromReply(reply([{ tool: "create_song", name: "Endless Praise", text: thirtyLines }]), ctx, recentOperatorText("title is Endless Praise", [{ from: "you", text: thirtyLines }]))
        expect(fullSongPlan.steps).toHaveLength(1)
        expect((fullSongPlan.steps[0] as any).lyrics.split("\n")).toHaveLength(30)
    })
})
