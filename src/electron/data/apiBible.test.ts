import fs from "fs"
import path from "path"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { API_BIBLE_VERSIONS, getApiBibleVersion, isOnlineApiBible } from "../../types/ApiBible"
import {
    API_BIBLE_BASE,
    CACHE_TTL_MS,
    FUMS_ENDPOINT,
    MAX_CACHED_CHAPTERS,
    clearApiBibleCache,
    defaultReportFums,
    fetchApiBibleChapter,
    getApiBibleCacheSize,
    parseApiBibleHtmlContent,
    parseApiBibleJsonContent,
    testApiBibleKey
} from "./apiBible"

const BIBLES_OK = {
    data: [
        { id: "de4e12af7f28f599-01", name: "King James Version", abbreviation: "KJV" },
        {
            id: "63097d2a0a2f7db3-01",
            name: "New King James Version",
            abbreviation: "NKJV",
            copyright: "New King James Version®, Copyright © 1982, Thomas Nelson. All rights reserved."
        },
        {
            id: "78a9f6124f344018-01",
            name: "New International Version",
            abbreviation: "NIV",
            copyright: "Holy Bible, New International Version®, NIV® Copyright © 1973, 1978, 1984, 2011 by Biblica, Inc.®"
        },
        {
            id: "a556c5305ee15c3f-01",
            name: "Christian Standard Bible",
            abbreviation: "CSB",
            copyright: "Christian Standard Bible®, Copyright © 2017 by Holman Bible Publishers."
        }
    ]
}

const CHAPTER_JSON_OK = {
    data: {
        id: "JHN.3",
        reference: "John 3",
        copyright: "New King James Version®, Copyright © 1982, Thomas Nelson. All rights reserved.",
        content: [
            {
                name: "para",
                type: "tag",
                items: [
                    { name: "verse", type: "tag", attrs: { number: "16", sid: "JHN 3:16" }, items: [{ type: "text", text: "16" }] },
                    { type: "text", text: "For God so loved the world, that he gave his only begotten Son," },
                    { name: "verse", type: "tag", attrs: { number: "17", sid: "JHN 3:17" }, items: [{ type: "text", text: "17" }] },
                    { type: "text", text: "For God sent not his Son into the world to condemn the world." }
                ]
            }
        ]
    },
    meta: { fumsToken: "tok-abc-123" }
}

function makeRes(body: any, ok = true, status = 200) {
    return {
        ok,
        status,
        json: async () => body
    } as Response
}

describe("apiBible client", () => {
    beforeEach(() => {
        clearApiBibleCache()
    })

    it("parses JSON tree content preserving exact wording without verse badges", () => {
        const verses = parseApiBibleJsonContent(CHAPTER_JSON_OK.data.content)
        expect(verses).toEqual([
            { number: 16, text: "For God so loved the world, that he gave his only begotten Son," },
            { number: 17, text: "For God sent not his Son into the world to condemn the world." }
        ])
    })

    it("parses HTML chapter fallback", () => {
        const html = `<p class="p"><span data-number="1" class="v">1</span>In the beginning God created the heaven and the earth. <span data-number="2" class="v">2</span>And the earth was without form, and void.</p>`
        expect(parseApiBibleHtmlContent(html)).toEqual([
            { number: 1, text: "In the beginning God created the heaven and the earth." },
            { number: 2, text: "And the earth was without form, and void." }
        ])
    })

    it("strips angle brackets from encoded and raw HTML in both HTML and JSON parsers (XSS blocker)", () => {
        const htmlWithEncoded = `<p><span data-number="1" class="v">1</span>In the beginning &lt;img src=x onerror=alert(1)&gt; God created.</p>`
        const htmlParsed = parseApiBibleHtmlContent(htmlWithEncoded)
        expect(htmlParsed).toHaveLength(1)
        expect(htmlParsed[0].text).not.toContain("<")
        expect(htmlParsed[0].text).not.toContain(">")

        const jsonWithMarkup = [
            { name: "verse", type: "tag", attrs: { number: "1" }, items: [] },
            { type: "text", text: "Hello &lt;img src=x onerror=alert(1)&gt; and <script>evil()</script> world" }
        ]
        const jsonParsed = parseApiBibleJsonContent(jsonWithMarkup)
        expect(jsonParsed).toHaveLength(1)
        expect(jsonParsed[0].text).not.toContain("<")
        expect(jsonParsed[0].text).not.toContain(">")
    })

    it("returns no_key when key is empty", async () => {
        const t = await testApiBibleKey("", { fetchImpl: vi.fn() })
        expect(t.ok).toBe(false)
        expect(t.code).toBe("no_key")

        const ch = await fetchApiBibleChapter({ bibleId: "api-bible-nkjv", bookNumber: 43, chapterNumber: 3 }, { getKey: () => "", fetchImpl: vi.fn() })
        expect(ch.ok).toBe(false)
        expect(ch.code).toBe("no_key")
    })

    it("maps 401, 403, 429, and network failures to clear error codes", async () => {
        const f401 = vi.fn(async () => makeRes({}, false, 401))
        expect((await testApiBibleKey("bad-key", { fetchImpl: f401 })).code).toBe("invalid_key")

        const f403 = vi.fn(async () => makeRes({}, false, 403))
        expect((await testApiBibleKey("no-access-key", { fetchImpl: f403 })).code).toBe("no_access")

        const f429 = vi.fn(async () => makeRes({}, false, 429))
        expect((await testApiBibleKey("quota-key", { fetchImpl: f429 })).code).toBe("quota")

        const fNet = vi.fn(async () => {
            throw new TypeError("fetch failed")
        })
        expect((await testApiBibleKey("offline-key", { fetchImpl: fNet })).code).toBe("offline")
    })

    it("only lists versions the key can actually access and rejects keys with none of NKJV/NIV/CSB", async () => {
        const onlyNiv = vi.fn(async () =>
            makeRes({
                data: [
                    { id: "de4e12af7f28f599-01", name: "King James Version", abbreviation: "KJV" },
                    { id: "78a9f6124f344018-01", name: "New International Version", abbreviation: "NIV" }
                ]
            })
        )
        const res = await testApiBibleKey("niv-only-key", { fetchImpl: onlyNiv })
        expect(res.ok).toBe(true)
        expect(res.available?.map((v) => v.abbreviation)).toEqual(["NIV"])
        expect(res.available?.[0].id).toBe("api-bible-niv")

        // Requesting CSB on an NIV-only key returns no_access
        const csb = await fetchApiBibleChapter({ bibleId: "api-bible-csb", bookNumber: 43, chapterNumber: 3 }, { getKey: () => "niv-only-key", fetchImpl: onlyNiv })
        expect(csb.ok).toBe(false)
        expect(csb.code).toBe("no_access")

        // Key with no supported versions fails cleanly
        const none = vi.fn(async () => makeRes({ data: [{ id: "kjv", name: "King James Version", abbreviation: "KJV" }] }))
        const resNone = await testApiBibleKey("valid-key-no-supported", { fetchImpl: none })
        expect(resNone.ok).toBe(false)
        expect(resNone.code).toBe("no_access")
    })

    it("handles HTTP 403 on an individual chapter fetch", async () => {
        const fetchImpl = vi.fn(async (url: any) => {
            if (String(url).startsWith(`${API_BIBLE_BASE}/bibles?`)) return makeRes(BIBLES_OK)
            return makeRes({}, false, 403)
        })
        const res = await fetchApiBibleChapter({ bibleId: "api-bible-niv", bookNumber: 43, chapterNumber: 3 }, { getKey: () => "k-403", fetchImpl })
        expect(res.ok).toBe(false)
        expect(res.code).toBe("no_access")
        expect(res.error).toContain("NIV")
    })

    it("fetches chapter with api-key header, reports FUMS token, isolates cache per version, and serves cache within 14d", async () => {
        let clock = 1_000_000
        const calls: Array<{ url: string; headers?: any }> = []
        const fumsTokens: string[] = []
        const fetchImpl = vi.fn(async (url: any, init: any) => {
            const u = String(url)
            calls.push({ url: u, headers: init?.headers })
            if (u.startsWith(`${API_BIBLE_BASE}/bibles?`)) return makeRes(BIBLES_OK)
            if (u.includes("/chapters/JHN.3")) return makeRes(CHAPTER_JSON_OK)
            return makeRes({}, false, 404)
        })

        const first = await fetchApiBibleChapter(
            { bibleId: "api-bible-nkjv", bookNumber: 43, chapterNumber: 3 },
            { getKey: () => "secret-key", fetchImpl, now: () => clock, reportFums: (tok) => fumsTokens.push(tok) }
        )
        expect(first.ok).toBe(true)
        expect(first.bibleId).toBe("api-bible-nkjv")
        expect(first.cached).toBe(false)
        expect(first.verses?.[0].number).toBe(16)
        expect(calls[0].headers["api-key"]).toBe("secret-key")
        expect(fumsTokens).toEqual(["tok-abc-123"])

        // Same chapter in CSB must NOT hit NKJV cache
        const csb = await fetchApiBibleChapter(
            { bibleId: "api-bible-csb", bookNumber: 43, chapterNumber: 3 },
            { getKey: () => "secret-key", fetchImpl, now: () => clock, reportFums: (tok) => fumsTokens.push(tok) }
        )
        expect(csb.ok).toBe(true)
        expect(csb.bibleId).toBe("api-bible-csb")
        expect(csb.cached).toBe(false)
        expect(calls[calls.length - 1].url).toContain("a556c5305ee15c3f-01")

        // Cache hit within TTL: no extra chapter fetch, FUMS still reported
        clock += 60_000
        const beforeCount = calls.length
        const second = await fetchApiBibleChapter(
            { bibleId: "api-bible-nkjv", bookNumber: 43, chapterNumber: 3 },
            { getKey: () => "secret-key", fetchImpl, now: () => clock, reportFums: (tok) => fumsTokens.push(tok) }
        )
        expect(second.ok).toBe(true)
        expect(second.cached).toBe(true)
        expect(calls.length).toBe(beforeCount)

        // Expire past 14-day TTL: must re-fetch
        clock += CACHE_TTL_MS + 1
        const third = await fetchApiBibleChapter(
            { bibleId: "api-bible-nkjv", bookNumber: 43, chapterNumber: 3 },
            { getKey: () => "secret-key", fetchImpl, now: () => clock, reportFums: (tok) => fumsTokens.push(tok) }
        )
        expect(third.ok).toBe(true)
        expect(third.cached).toBe(false)
        expect(calls.length).toBeGreaterThan(beforeCount)
    })

    it("enforces MAX_CACHED_CHAPTERS LRU limit and clears cache on demand", async () => {
        const fetchImpl = vi.fn(async (url: any) => {
            const u = String(url)
            if (u.startsWith(`${API_BIBLE_BASE}/bibles?`)) return makeRes(BIBLES_OK)
            return makeRes(CHAPTER_JSON_OK)
        })

        for (let ch = 1; ch <= MAX_CACHED_CHAPTERS + 5; ch++) {
            const res = await fetchApiBibleChapter(
                { bibleId: "api-bible-nkjv", bookNumber: 1, chapterNumber: ch },
                { getKey: () => "lru-key", fetchImpl, reportFums: () => {} }
            )
            expect(res.ok).toBe(true)
        }
        expect(getApiBibleCacheSize()).toBe(MAX_CACHED_CHAPTERS)

        clearApiBibleCache()
        expect(getApiBibleCacheSize()).toBe(0)
    })

    it("returns bad_response instead of empty verses", async () => {
        const fetchImpl = vi.fn(async (url: any) => {
            if (String(url).includes("/bibles?")) return makeRes(BIBLES_OK)
            return makeRes({ data: { content: [] }, meta: {} })
        })
        const res = await fetchApiBibleChapter({ bibleId: "api-bible-nkjv", bookNumber: 43, chapterNumber: 3 }, { getKey: () => "k", fetchImpl })
        expect(res.ok).toBe(false)
        expect(res.code).toBe("bad_response")
    })

    it("reports FUMS manually with anonymous ids and without uId or API key", () => {
        const fetchImpl = vi.fn(async () => makeRes({}, true, 200))
        defaultReportFums("tok-xyz", fetchImpl as any)
        expect(fetchImpl).toHaveBeenCalledTimes(1)
        const sentUrl = String((fetchImpl.mock.calls[0] as any[])[0])
        expect(sentUrl.startsWith(`${FUMS_ENDPOINT}?t=tok-xyz&dId=`)).toBe(true)
        expect(sentUrl).toContain("&sId=")
        expect(sentUrl).not.toContain("uId=")
    })

    it("keeps keys encrypted in aiKeys and filtered in preload logs", () => {
        const aiKeys = fs.readFileSync(path.join(__dirname, "../ai/setup/aiKeys.ts"), "utf8")
        expect(aiKeys).toContain("apiBibleKey")
        expect(aiKeys).toMatch(/setApiBibleKey[\s\S]*encryptSecret/)

        const preload = fs.readFileSync(path.join(__dirname, "../preload.ts"), "utf8")
        expect(preload).toMatch(/filteredChannelsData[\s\S]*"API_BIBLE_SET_KEY"/)
        expect(preload).toMatch(/filteredChannelsData[\s\S]*"API_BIBLE_TEST_KEY"/)
    })

    it("defines verified IDs, <=135-char attributions, and NIV non-commercial note for NKJV, NIV, CSB", () => {
        expect(API_BIBLE_VERSIONS.map((v) => [v.abbreviation, v.apiBibleId])).toEqual([
            ["NKJV", "63097d2a0a2f7db3-01"],
            ["NIV", "78a9f6124f344018-01"],
            ["CSB", "a556c5305ee15c3f-01"]
        ])
        for (const v of API_BIBLE_VERSIONS) {
            expect(v.attributionShort.length).toBeLessThanOrEqual(135)
            expect(v.attributionShort).toContain("api.bible")
            expect(isOnlineApiBible(v.localId)).toBe(true)
            expect(getApiBibleVersion(v.apiBibleId)?.localId).toBe(v.localId)
        }
        expect(getApiBibleVersion("api-bible-nkjv")?.attributionShort).toContain("Thomas Nelson")
        expect(getApiBibleVersion("api-bible-niv")?.attributionShort).toContain("Biblica")
        expect(getApiBibleVersion("api-bible-niv")?.termsNote).toMatch(/non-commercial/i)
        expect(getApiBibleVersion("api-bible-csb")?.attributionShort).toContain("Holman Bible Publishers")
    })

    it("blocks saving online-API Bibles as shows across all entry paths and supports voice version names", () => {
        const scriptureTs = fs.readFileSync(path.join(__dirname, "../../frontend/components/drawer/bible/scripture.ts"), "utf8")
        expect(scriptureTs).toMatch(/createScriptureShow[\s\S]*isOnlineApiBible/)
        expect(scriptureTs).toMatch(/getScriptureShow[\s\S]*biblesContent\.some\(\(b\) => isOnlineApiBible\(b\?\.id\)\)[\s\S]*return null/)

        const dropActions = fs.readFileSync(path.join(__dirname, "../../frontend/components/helpers/dropActions.ts"), "utf8")
        const matches = dropActions.match(/isOnlineApiBible\(b\?\.id\)/g) || []
        expect(matches.length).toBeGreaterThanOrEqual(2)

        const bibleFast = fs.readFileSync(path.join(__dirname, "../../frontend/components/drawer/bible/bibleFast.ts"), "utf8")
        expect(bibleFast).toMatch(/nkjv:/)
        expect(bibleFast).toMatch(/niv:/)
        expect(bibleFast).toMatch(/csb:/)

        const keyCard = fs.readFileSync(path.join(__dirname, "../../frontend/components/main/popups/ApiBibleKeyCard.svelte"), "utf8")
        expect(keyCard).toMatch(/non-commercial/i)
        expect(keyCard).toContain("NIV")
    })
})
