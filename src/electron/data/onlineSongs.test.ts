import { afterEach, describe, expect, it, vi } from "vitest"
import {
    MAX_SHOW_BYTES,
    extractDriveFolderId,
    fetchOnlineSong,
    listOnlineSongs,
    parseDriveFolderHtml,
    sanitizeCssStyle,
    sanitizeSlideColor,
    sanitizeSongFileName,
    validateAndSanitizeShow
} from "./onlineSongs"

afterEach(() => {
    vi.unstubAllGlobals()
})

describe("extractDriveFolderId", () => {
    it("extracts folder IDs from valid Google Drive URLs or bare IDs", () => {
        expect(extractDriveFolderId("https://drive.google.com/drive/folders/AbCdEfGhIjKlMnOpQrSt")).toBe("AbCdEfGhIjKlMnOpQrSt")
        expect(extractDriveFolderId("https://drive.google.com/drive/u/0/folders/AbCdEfGhIjKlMnOpQrSt?usp=sharing")).toBe("AbCdEfGhIjKlMnOpQrSt")
        expect(extractDriveFolderId("https://drive.google.com/embeddedfolderview?id=AbCdEfGhIjKlMnOpQrSt#list")).toBe("AbCdEfGhIjKlMnOpQrSt")
        expect(extractDriveFolderId("https://drive.google.com/open?id=AbCdEfGhIjKlMnOpQrSt")).toBe("AbCdEfGhIjKlMnOpQrSt")
        expect(extractDriveFolderId("AbCdEfGhIjKlMnOpQrSt")).toBe("AbCdEfGhIjKlMnOpQrSt")
    })

    it("rejects non-Google hosts, http links, and invalid IDs", () => {
        expect(extractDriveFolderId("")).toBeNull()
        expect(extractDriveFolderId("http://drive.google.com/drive/folders/AbCdEfGhIjKlMnOpQrSt")).toBeNull()
        expect(extractDriveFolderId("https://evil.example.com/drive/folders/AbCdEfGhIjKlMnOpQrSt")).toBeNull()
        expect(extractDriveFolderId("https://drive.google.com.evil.test/drive/folders/AbCdEfGhIjKlMnOpQrSt")).toBeNull()
        expect(extractDriveFolderId("short")).toBeNull()
    })
})

describe("sanitizeSongFileName", () => {
    it("strips .show extension, path traversal, and illegal characters", () => {
        expect(sanitizeSongFileName("Amazing Grace.show")).toBe("Amazing Grace")
        expect(sanitizeSongFileName("../../etc/passwd.show")).toBe("passwd")
        expect(sanitizeSongFileName("..\\..\\Windows\\System32\\Song:1?.show")).toBe("Song 1")
        expect(sanitizeSongFileName("CON.show")).toBe("CON_")
        expect(sanitizeSongFileName("   ...   ")).toBe("")
        expect(sanitizeSongFileName("A".repeat(260) + ".show").length).toBeLessThanOrEqual(200)
    })
})

describe("parseDriveFolderHtml", () => {
    const sampleHtml = `
        <div class="flip-entries">
            <div class="flip-entry" id="entry-11111111111111111111">
                <a href="https://drive.google.com/file/d/11111111111111111111/view?usp=drive_web">
                    <div class="flip-entry-title">Bless the Lord &amp; Rejoice.show</div>
                </a>
            </div>
            <div class="flip-entry" id="entry-22222222222222222222">
                <a href="https://drive.google.com/file/d/22222222222222222222/view?usp=drive_web">
                    <div class="flip-entry-title">../../Amazing&#39;s Grace.SHOW</div>
                </a>
            </div>
            <div class="flip-entry" id="entry-33333333333333333333">
                <a href="https://drive.google.com/file/d/33333333333333333333/view?usp=drive_web">
                    <div class="flip-entry-title">Readme.pdf</div>
                </a>
            </div>
            <div class="flip-entry" id="entry-11111111111111111111">
                <a href="https://drive.google.com/file/d/11111111111111111111/view?usp=drive_web">
                    <div class="flip-entry-title">Duplicate.show</div>
                </a>
            </div>
        </div>
    `

    it("parses .show entries, decodes entities, sanitizes names, ignores non-.show, and deduplicates", () => {
        const entries = parseDriveFolderHtml(sampleHtml)
        expect(entries).toEqual([
            { id: "22222222222222222222", name: "Amazing's Grace", fileName: "Amazing's Grace.show" },
            { id: "11111111111111111111", name: "Bless the Lord & Rejoice", fileName: "Bless the Lord & Rejoice.show" }
        ])
    })
})

describe("validateAndSanitizeShow", () => {
    it("accepts a native [id, show] tuple and strips untrusted media, actions, and non-text items", () => {
        const malicious = JSON.stringify([
            "song_id_123",
            {
                name: "../Evil/Holy Song",
                category: "custom",
                actions: [{ id: "run_cmd" }],
                media: { m1: { path: "/etc/passwd", type: "video" } },
                meta: { title: "Holy Song", author: "Writer", copyright: "2020" },
                settings: { activeLayout: "lay1", template: "bad" },
                slides: {
                    s1: {
                        group: "Verse 1",
                        color: "#123456",
                        actions: { run: "rm -rf" },
                        items: [
                            {
                                type: "text",
                                style: "top:0;",
                                lines: [{ align: "center", text: [{ value: "Line one", style: "" }] }]
                            },
                            {
                                type: "media",
                                src: "/local/secret.mp4",
                                lines: []
                            }
                        ]
                    },
                    s2: {
                        group: "Chorus",
                        color: "#654321",
                        items: [{ lines: [{ align: "", text: [{ value: "Chorus line", style: "" }] }] }]
                    }
                },
                layouts: {
                    lay1: {
                        name: "Default",
                        notes: "",
                        slides: [
                            { id: "s1", background: "m1", actions: { runAction: ["a1"] }, audio: ["a2"], overlays: ["o1"], nextTimer: 5 },
                            { id: "s2", disabled: true }
                        ]
                    }
                }
            }
        ])

        const res = validateAndSanitizeShow(malicious)
        expect(res.ok).toBe(true)
        if (!res.ok) return

        expect(res.id).toBe("song_id_123")
        expect(res.show.name).toBe("Holy Song")
        expect(res.show.category).toBe("song")
        expect(res.show.media).toEqual({})
        expect((res.show as any).actions).toBeUndefined()
        expect(res.show.slides.s1.actions).toBeUndefined()
        expect(res.show.slides.s1.items).toHaveLength(1)
        expect(res.show.slides.s1.items[0].type).toBe("text")
        expect(res.show.layouts.lay1.slides).toEqual([{ id: "s1" }, { id: "s2", disabled: true }])
        expect(res.preview).toEqual({
            title: "Holy Song",
            author: "Writer",
            copyright: "2020",
            slides: [{ group: "Verse 1", lines: ["Line one"] }]
        })
    })

    it("enforces CSS function/URI allowlist and strips image-set, src, url, expression, @import while keeping normal song styles", () => {
        expect(sanitizeCssStyle("font-size: 100px; background-image: url(https://evil.test/p.png); color: #FFFFFF")).toBe("font-size: 100px;color: #FFFFFF;")
        expect(sanitizeCssStyle("background: /*bypass*/url('file:///etc/passwd'); text-align: center")).toBe("text-align: center;")
        expect(sanitizeCssStyle("width: expression(alert(1)); @import 'https://evil.test/a.css'; behavior: url(x.htc); font-weight: bold")).toBe("font-weight: bold;")
        // Bypasses from QA round 2: image-set, -webkit-image-set, src(), URI schemes, unclosed comments, backslashes
        expect(sanitizeCssStyle('background-image: image-set("https://evil.test/x.png" 1x); color: #fff')).toBe("color: #fff;")
        expect(sanitizeCssStyle('background-image: -webkit-image-set("https://evil.test/x.png" 1x); font-size: 80px')).toBe("font-size: 80px;")
        expect(sanitizeCssStyle('background-image: src("https://evil.test/x.png"); color: #eee')).toBe("color: #eee;")
        expect(sanitizeCssStyle("background: data:image/png;base64,AAA; color: #111")).toBe("color: #111;")
        expect(sanitizeCssStyle("color: #222; background: \\75rl(x)")).toBe("color: #222;")
        expect(sanitizeCssStyle("color: #333; /* unclosed comment background: url(https://evil.test/x)")).toBe("color: #333;")
        // Normal song styles survive unchanged (quoted font-family, rgb/rgba/hsl/calc/gradients)
        const realSongStyle = "font-family: 'Montserrat';font-weight: bold;color: #FFFFFF;text-shadow: 2px 2px 10px rgb(0 0 0 / 80%);font-size: 100px;"
        expect(sanitizeCssStyle(realSongStyle)).toBe(realSongStyle)
        expect(sanitizeCssStyle("background: linear-gradient(180deg, rgba(0,0,0,0.5), hsla(200, 50%, 50%, 0.8)); width: calc(100% - 20px);")).toBe(
            "background: linear-gradient(180deg, rgba(0,0,0,0.5), hsla(200, 50%, 50%, 0.8));width: calc(100% - 20px);"
        )
        expect(sanitizeSlideColor("#7c2d54")).toBe("#7c2d54")
        expect(sanitizeSlideColor("rgb(255, 255, 255)")).toBe("rgb(255, 255, 255)")
        expect(sanitizeSlideColor("red; background: url(https://evil.test/x)")).toBeNull()

        const payload = JSON.stringify({
            name: "Styled Song",
            slides: {
                s1: {
                    group: "Verse",
                    color: "#112233; background-image: url(https://evil.test/x)",
                    items: [
                        {
                            type: "text",
                            style: "top:88px; background-image: url(https://evil.test/bg.png); width:1820px;",
                            align: "background: url(file:///etc/passwd); align-items: center;",
                            lines: [
                                {
                                    align: "text-align: center; background: url(https://evil.test/line.png);",
                                    text: [{ value: "Holy", style: "font-size: 90px; background-image: url(https://evil.test/txt.png); color: #FFF;" }]
                                }
                            ]
                        }
                    ]
                }
            },
            layouts: { l1: { name: "Default", slides: [{ id: "s1" }] } }
        })

        const res = validateAndSanitizeShow(payload)
        expect(res.ok).toBe(true)
        if (!res.ok) return
        expect(res.show.slides.s1.color).toBeNull()
        const item = res.show.slides.s1.items[0]
        expect(item.style).toBe("top:88px;width:1820px;")
        expect(item.align).toBe("align-items: center;")
        expect(item.lines[0].align).toBe("text-align: center;")
        expect(item.lines[0].text[0].style).toBe("font-size: 90px;color: #FFF;")
    })

    it("rejects malformed JSON, missing slides, and oversized payloads", () => {
        expect(validateAndSanitizeShow("")).toMatchObject({ ok: false })
        expect(validateAndSanitizeShow("{not-json")).toMatchObject({ ok: false })
        expect(validateAndSanitizeShow(JSON.stringify({ name: "No slides" }))).toMatchObject({ ok: false })
        expect(validateAndSanitizeShow("x".repeat(MAX_SHOW_BYTES + 10))).toMatchObject({ ok: false })
    })
})

describe("listOnlineSongs & fetchOnlineSong network guards", () => {
    it("blocks redirects to non-Google hosts and HTML error pages", async () => {
        const redirectBad = vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://evil.test/x" } }))
        vi.stubGlobal("fetch", redirectBad)
        expect((await listOnlineSongs("AbCdEfGhIjKlMnOpQrSt")).error).toMatch(/Google Drive/i)

        const htmlPage = vi.fn(async () => new Response("<html>Quota</html>", { status: 200, headers: { "content-type": "text/html" } }))
        vi.stubGlobal("fetch", htmlPage)
        expect((await fetchOnlineSong("AbCdEfGhIjKlMnOpQrSt")).error).toMatch(/Google Drive/i)
    })

    it("downloads and sanitizes a valid .show file from Google Drive", async () => {
        const payload = JSON.stringify({
            name: "Test Song",
            slides: { a: { group: "Verse", items: [{ lines: [{ align: "", text: [{ value: "Praise", style: "" }] }] }] } },
            layouts: { l1: { name: "Default", slides: [{ id: "a" }] } }
        })
        const okFetch = vi.fn(async () => new Response(payload, { status: 200, headers: { "content-type": "application/json" } }))
        vi.stubGlobal("fetch", okFetch)
        const res = await fetchOnlineSong("AbCdEfGhIjKlMnOpQrSt")
        expect(res.error).toBeUndefined()
        expect(res.show?.name).toBe("Test Song")
        expect(res.preview?.slides).toEqual([{ group: "Verse", lines: ["Praise"] }])
    })
})
