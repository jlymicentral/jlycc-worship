import { get } from "svelte/store"
import { API_BIBLE_VERSIONS, getApiBibleVersion, isOnlineApiBible, type ApiBibleAvailableVersion } from "../../../../types/ApiBible"
import { Main } from "../../../../types/IPC/Main"
import type { BibleCategories } from "../../../../types/Tabs"
import { defaultBibleBookNames } from "../../../converters/bibleReference"
import { scriptures } from "../../../stores"

export { API_BIBLE_VERSIONS, getApiBibleVersion, isOnlineApiBible }

export function onlineBibleSaveBlockedMessage(id?: string | null): string {
    const abbr = getApiBibleVersion(id)?.abbreviation || "Online Bible"
    return `${abbr} (online) can be shown live but not saved as a show.`
}

export class ApiBibleError extends Error {
    code: string
    constructor(message: string, code = "offline") {
        super(message)
        this.name = "ApiBibleError"
        this.code = code
    }
}

// Standard Protestant 66-book chapter counts so the Bible drawer book/chapter picker works without bulk requests
const CHAPTER_COUNTS = [
    0,
    50, 40, 27, 36, 34, 24, 21, 4, 31, 24,
    22, 25, 29, 36, 10, 13, 10, 42, 150, 31,
    12, 8, 66, 52, 5, 48, 12, 14, 3, 9,
    1, 4, 7, 3, 3, 3, 2, 14, 4,
    28, 16, 24, 21, 28, 16, 16, 13, 6, 6,
    4, 4, 5, 3, 6, 4, 3, 1, 13, 5,
    5, 3, 5, 1, 1, 1, 22
]

const BOOK_ABBRS = [
    "",
    "Gen", "Exod", "Lev", "Num", "Deut", "Josh", "Judg", "Ruth", "1 Sam", "2 Sam",
    "1 Kgs", "2 Kgs", "1 Chr", "2 Chr", "Ezra", "Neh", "Esth", "Job", "Ps", "Prov",
    "Eccl", "Song", "Isa", "Jer", "Lam", "Ezek", "Dan", "Hos", "Joel", "Amos",
    "Obad", "Jonah", "Mic", "Nah", "Hab", "Zeph", "Hag", "Zech", "Mal",
    "Matt", "Mark", "Luke", "John", "Acts", "Rom", "1 Cor", "2 Cor", "Gal", "Eph",
    "Phil", "Col", "1 Thess", "2 Thess", "1 Tim", "2 Tim", "Titus", "Phlm", "Heb", "Jas",
    "1 Pet", "2 Pet", "1 John", "2 John", "3 John", "Jude", "Rev"
]

// Register ONLY the versions the key can actually access, removing any previously registered ones that are no longer available.
export function registerOnlineBibles(available: ApiBibleAvailableVersion[]) {
    const allowedIds = new Set(available.map((v) => v.id))
    scriptures.update((all) => {
        const next = { ...all }
        for (const def of API_BIBLE_VERSIONS) {
            if (!allowedIds.has(def.localId)) delete next[def.localId]
        }
        for (const item of available) {
            const def = getApiBibleVersion(item.id)
            if (!def) continue
            next[def.localId] = {
                name: def.name,
                id: def.localId,
                api: true,
                attributionRequired: true,
                attributionString: def.attributionShort,
                copyright: item.copyright || def.attributionFull,
                favorite: all[def.localId]?.favorite
            } as BibleCategories
        }
        return next
    })
}

export function unregisterOnlineBibles() {
    scriptures.update((all) => {
        let changed = false
        const next = { ...all }
        for (const def of API_BIBLE_VERSIONS) {
            if (next[def.localId]) {
                delete next[def.localId]
                changed = true
            }
        }
        return changed ? next : all
    })
}

export async function syncOnlineBibles(): Promise<string[]> {
    const { requestMain } = await import("../../../IPC/main")
    const status = await requestMain(Main.API_BIBLE_KEY_STATUS).catch(() => null)
    if (!status?.hasKey) {
        unregisterOnlineBibles()
        return []
    }
    const test = await requestMain(Main.API_BIBLE_TEST_KEY, undefined, undefined, 20000).catch(() => null)
    if (!test?.ok) {
        if (test?.code === "invalid_key" || test?.code === "no_access" || test?.code === "no_key") unregisterOnlineBibles()
        return []
    }
    const available = test.available || []
    registerOnlineBibles(available)
    return available.map((v) => v.id)
}

function makeBooks() {
    return Array.from({ length: 66 }, (_, idx) => {
        const number = idx + 1
        const count = CHAPTER_COUNTS[number] || 1
        return {
            number,
            name: defaultBibleBookNames[number] || `Book ${number}`,
            keyName: String(number),
            chapters: Array.from({ length: count }, (__, c) => ({ number: c + 1, verses: [] }))
        }
    })
}

// Lightweight JsonBible-compatible adapter backed by Main.API_BIBLE_CHAPTER (main process handles key, cache, and FUMS)
export function createApiBibleInstance(bibleId: string = API_BIBLE_VERSIONS[0].localId) {
    const def = getApiBibleVersion(bibleId) || API_BIBLE_VERSIONS[0]
    const books = makeBooks()

    return {
        data: {
            name: def.name,
            metadata: {
                title: def.name,
                abbreviation: def.abbreviation,
                copyright: def.attributionFull
            },
            books
        },
        getBooks: () => books,
        getBook: async (bookRef: number | string) => {
            const bookNumber = Number(bookRef)
            const bookMeta = books[bookNumber - 1]
            if (!bookMeta) throw new ApiBibleError("Invalid Bible book.", "not_found")
            return {
                number: bookNumber,
                name: bookMeta.name,
                data: bookMeta,
                getAbbreviation: () => BOOK_ABBRS[bookNumber] || bookMeta.name.slice(0, 3),
                getChapter: async (chapterRef: number | string) => {
                    const chapterNumber = Number(chapterRef)
                    const { requestMain } = await import("../../../IPC/main")
                    const res = await requestMain(Main.API_BIBLE_CHAPTER, { bibleId: def.localId, bookNumber, chapterNumber })
                    if (!res?.ok || !res.verses?.length) {
                        throw new ApiBibleError(res?.error || `Could not load ${def.abbreviation} chapter from API.Bible.`, res?.code || "offline")
                    }
                    const verses = res.verses
                    const byNum = new Map<number, string>(verses.map((v) => [Number(v.number), v.text]))
                    return {
                        data: { number: chapterNumber, verses },
                        getVerse: (id: number | string) => {
                            const num = Number(id)
                            const text = byNum.get(num) || ""
                            return { number: num, text, getHTML: () => text }
                        },
                        getVerses: (ids: (number | string)[]) =>
                            ids
                                .map((id) => Number(id))
                                .filter((num) => byNum.has(num))
                                .map((num) => ({ number: num, text: byNum.get(num) || "" }))
                    }
                }
            }
        }
    } as any
}
