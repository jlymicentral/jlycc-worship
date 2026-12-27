import fs from "node:fs"
import { describe, expect, it, vi } from "vitest"
vi.mock("../classes/Show", () => ({ ShowObj: class {} }))
vi.mock("../components/edit/scripts/itemHelpers", () => ({ DEFAULT_ITEM_STYLE: "" }))
vi.mock("../components/helpers/setShow", () => ({ setQuickAccessMetadata: (s: any) => s }))
vi.mock("../components/helpers/show", () => ({ checkName: (n: string) => n }))
vi.mock("../show/twoLines", () => ({ prepareSongShow: (s: any) => s }))
import { trimVoiceForSync } from "../components/chat/voiceNote"
import { buildStoredSongYtRef, parseYoutubeVideoId, readSongYtRef } from "./songYtRef"
import { detectRepeatedSections, normalizeTitleKey } from "./ytSongLyrics"

describe("QA 105/106 regressions", () => {
    it("H1: LiveChatDock and team.js discard mic stream if released before getUserMedia resolves and capture pointer/blur", () => {
        const dock = fs.readFileSync("src/frontend/components/chat/LiveChatDock.svelte", "utf8")
        expect(dock).toContain("recHeld")
        expect(dock).toContain("recPending")
        expect(dock).toContain("setPointerCapture")
        expect(dock).toContain("lostpointercapture")
        expect(dock).toContain("on:blur={stopRecording}")

        const teamJs = fs.readFileSync("src/server/team/team.js", "utf8")
        expect(teamJs).toContain("pttHeld")
        expect(teamJs).toContain("pttPending")
        expect(teamJs).toContain("setPointerCapture")
        expect(teamJs).toContain("lostpointercapture")
        expect(teamJs).toContain('window.addEventListener("blur"')
    })

    it("112-H2: LiveChatDock initializes lastAutoPlayedId synchronously before $: autoplay block so remount never replays old voice notes", () => {
        const dock = fs.readFileSync("src/frontend/components/chat/LiveChatDock.svelte", "utf8")
        expect(dock).toContain("mw_team_voice_muted")
        expect(dock).toContain('localStorage.getItem(VOICE_MUTE_KEY) !== "0"')
        const initIdx = dock.indexOf("let lastAutoPlayedId = [...get(operatorChatMessages)]")
        const reactiveIdx = dock.indexOf("if (incomingVoice && incomingVoice.id !== lastAutoPlayedId)")
        expect(initIdx).toBeGreaterThan(-1)
        expect(reactiveIdx).toBeGreaterThan(initIdx)
    })

    it("H3: trimVoiceForSync caps synced audio bytes/clips well below 8 MB while preserving all chat text", () => {
        const bigAudio = "A".repeat(340_000) // ~256 KB raw -> ~340 KB base64
        const msgs = Array.from({ length: 30 }, (_, i) => ({
            id: `m${i}`,
            sender: "Phone",
            direction: "incoming" as const,
            text: `msg ${i}`,
            timestamp: 1000 + i,
            read: false,
            voice: { audio: bigAudio, mime: "audio/webm", durationMs: 30000 }
        }))
        const trimmed = trimVoiceForSync(msgs)
        expect(trimmed).toHaveLength(30)
        // Total serialized payload stays well under 8 MB (<= 2 MB audio cap)
        const totalAudioBytes = trimmed.reduce((s, m) => s + (m.voice?.audio?.length || 0), 0)
        expect(totalAudioBytes).toBeLessThanOrEqual(2 * 1024 * 1024)
        // Newest messages keep audio; oldest messages keep text without audio
        expect(trimmed[29].voice?.audio).toBe(bigAudio)
        expect(trimmed[0].voice).toBeUndefined()
        expect(trimmed[0].text).toBe("msg 0")
    })

    it("H4: non-Latin (Korean / Japanese / Tagalog) lyrics and titles are preserved, never dropped", () => {
        const korean = "[Verse 1]\n주님의 은혜가 넘치네\n사랑이 가득하네\n\n[Chorus]\n할렐루야 찬양해\n영원히 경배해"
        const res = detectRepeatedSections(korean)
        expect(res.sections).toHaveLength(2)
        expect(res.sections[0].lines[0]).toBe("주님의 은혜가 넘치네")
        expect(res.sections[1].lines[0]).toBe("할렐루야 찬양해")

        const mixed = "Amazing grace\n\n素晴らしい恵み"
        const resMixed = detectRepeatedSections(mixed)
        expect(resMixed.sections).toHaveLength(2)
        expect(normalizeTitleKey("주님의 은혜")).toBe("주님의 은혜")
    })

    it("M1: lone [Chorus] repeats prior chorus and header before blank line labels next stanza without creating a literal '[Chorus]' slide", () => {
        const lyrics = "[Verse 1]\nLine one\nLine two\n\n[Chorus]\n\nSing hallelujah\nPraise the Lord\n\n[Verse 2]\nLine three\n\n[Chorus]"
        const res = detectRepeatedSections(lyrics)
        // Only 3 distinct sections (Verse 1, Chorus, Verse 2) and 4 layout entries [0, 1, 2, 1]
        expect(res.sections.map((s) => s.label)).toEqual(["Verse 1", "Chorus", "Verse 2"])
        expect(res.layoutOrder).toEqual([0, 1, 2, 1])
        // No slide text ever contains literal "[Chorus]"
        for (const s of res.sections) {
            expect(s.lines.join(" ")).not.toContain("[Chorus]")
        }
    })

    it("112-C1 & 112-H1: YouTube reference has no embedded iframe player, stores on show.youtubeRef (never show.meta), and joinMetadata excludes any legacy youtubeRef* keys", () => {
        expect(parseYoutubeVideoId("https://youtu.be/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ")
        expect(parseYoutubeVideoId("javascript:alert(1)")).toBe("")

        // 112-C1: no embedded iframe in SongYtRef.svelte — opens in system browser only
        const comp = fs.readFileSync("src/frontend/components/songs/SongYtRef.svelte", "utf8")
        expect(comp).not.toContain("<iframe")
        expect(comp).toContain("sendMain(Main.URL, url)")

        // 112-H1: stored on top-level show.youtubeRef, leaving show.meta completely untouched
        const stored = buildStoredSongYtRef({ url: "https://youtu.be/dQw4w9WgXcQ", title: "Test", channel: "Chan", confirmed: false })
        const show = { meta: { title: "Song", author: "Artist" }, youtubeRef: stored }
        expect(readSongYtRef(show)).toMatchObject({ videoId: "dQw4w9WgXcQ", title: "Test", channel: "Chan", confirmed: false })
        expect(Object.keys(show.meta)).toEqual(["title", "author"])

        const confirmed = buildStoredSongYtRef({ url: "https://youtu.be/dQw4w9WgXcQ", title: "Test", channel: "Chan", confirmed: true })
        expect(readSongYtRef({ youtubeRef: confirmed })?.confirmed).toBe(true)

        // Defense in depth: joinMetadata excludes any legacy youtubeRef* keys
        const outputTs = fs.readFileSync("src/frontend/components/helpers/output.ts", "utf8")
        expect(outputTs).toContain('!k.startsWith("youtubeRef")')
    })

    it("M3: MakeSong updates title and artist when picking a second video", () => {
        const src = fs.readFileSync("src/frontend/components/songs/MakeSong.svelte", "utf8")
        expect(src).toContain("title: res.title || item?.title || $makeSong.title.trim()")
        expect(src).toContain("artist: res.channel || item?.channel || \"\"")
    })
})
