import { get, writable } from "svelte/store"
import { defaultBibleBookNames } from "../../../converters/bibleReference"
import { parseBibleQuery, stepVerse, type BibleQuery } from "../../../converters/bibleQuery"
import { activeDrawerTab, activeScripture, drawerTabsData, openScripture, scriptures, scripturesCache, special } from "../../../stores"
import { setDrawerTabData } from "../../helpers/historyHelpers"
import { ensureBundledBibles, loadJsonBible, playScripture } from "./scripture"
import { isOnlineApiBible } from "./apiBibleAdapter"
import { noteManualVerseSearch } from "./listenStore"
import type { QuoteVerse } from "./voice"

// Ctrl+B: type a reference, Enter, and it is on the output. Arrow keys step verses, Tab cycles the translation.

export const bibleFastOpen = writable(false)
export const bibleFastQuery = writable("") // the text in the box
export const bibleFastSelectTick = writable(0) // bumped to ask the box to select its text
export const bibleFastStatus = writable<{ text: string; ms: number | null; error: boolean }>({ text: "", ms: null, error: false })

let current: BibleQuery | null = null

export const bibleFastGoesLive = () => get(special).bibleFastLive !== false

function setStatus(text: string, ms: number | null = null, error = false) {
    bibleFastStatus.set({ text, ms, error })
}

const localIds = () => Object.keys(get(scriptures)).filter((id) => !get(scriptures)[id].api)
const usableIds = () => Object.keys(get(scriptures)).filter((id) => !get(scriptures)[id].api || isOnlineApiBible(id))

function activeTranslation() {
    const ids = usableIds()
    const tab = get(drawerTabsData).scripture?.activeSubTab || ""
    return ids.includes(tab) ? tab : ids[0] || ""
}

// shows the reference; live = straight to the output, otherwise it only opens in the Bible tab as preview
// instant = no crossfade: a spoken verse has to be readable within a second
async function show(query: BibleQuery, live: boolean, instant = false) {
    await ensureBundledBibles()
    const id = activeTranslation()
    if (!id) return setStatus("No Bible installed. Open Scripture > catalog.", null, true)

    // load the Bible now: the first Enter on a cold start must not depend on the Bible tab having been opened
    const first = get(scriptures)[id]?.collection?.versions?.[0] || id
    if (!(await loadJsonBible(first))) return setStatus(`Could not load the Bible "${get(scriptures)[id]?.customName || get(scriptures)[id]?.name || id}".`, null, true)

    const started = performance.now()
    if (get(drawerTabsData).scripture?.activeSubTab !== id) setDrawerTabData("scripture", id)
    const verses = query.verses.length ? query.verses : [1]
    current = { ...query, verses }

    if (live) {
        activeScripture.set({ id, reference: { book: query.book, chapters: [query.chapter], verses: [verses] } })
        if (!(await playScripture(instant))) return setStatus("Could not show on screen. Check the output is on and not locked.", null, true)
    } else {
        activeDrawerTab.set("scripture")
        openScripture.set({ book: query.book, chapter: query.chapter, verses: [verses], play: false })
    }

    const ms = Math.round(performance.now() - started)
    setStatus(`${get(scriptures)[id]?.customName || get(scriptures)[id]?.name || id}: ${defaultBibleBookNames[query.book]} ${query.chapter}:${verses[0]}${verses.length > 1 ? "-" + verses[verses.length - 1] : ""}`, ms)
}

// true when the reference was put on the screen (or opened as preview)
export async function bibleFastEnter(text: string, live = bibleFastGoesLive(), instant = false): Promise<boolean> {
    const query = parseBibleQuery(text)
    if (!query) {
        setStatus("Not a Bible reference. Try: john 3:16, 1 cor 13:4-7, Juan 3:16", null, true)
        return false
    }
    await show(query, live, instant)
    return !get(bibleFastStatus).error
}

// Enter in the box: a good reference goes out and the box STAYS open with the text selected, so the arrow keys and Tab
// keep stepping and typing replaces it. The query is never touched here, so a quick reopen cannot mix old and new text.
export async function bibleFastSubmit(): Promise<boolean> {
    const query = parseBibleQuery(get(bibleFastQuery))
    const ok = await bibleFastEnter(get(bibleFastQuery))
    if (ok) {
        bibleFastSelectTick.update((a) => a + 1)
        if (query) noteManualVerseSearch(query.book - 1, query.chapter, query.verses.length ? query.verses : [1])
    }
    return ok
}

// Ctrl+B: closed -> open with an empty box; open -> close
export function bibleFastShortcut() {
    if (get(bibleFastOpen)) return bibleFastOpen.set(false)
    bibleFastQuery.set("")
    bibleFastOpen.set(true)
}

async function lastVerseOf(query: BibleQuery) {
    try {
        const bible = await loadJsonBible(activeTranslation())
        const chapter = await (await bible?.getBook(query.book))?.getChapter(query.chapter)
        return Math.max(0, ...(chapter?.data?.verses || []).map((v: any) => Number(v.number) || 0)) || 176
    } catch {
        return 176
    }
}

export async function bibleFastStep(direction: 1 | -1, instant = false) {
    if (!current) return
    const next = stepVerse(current, direction, await lastVerseOf(current))
    await show(next, bibleFastGoesLive(), instant)
}

// Preacher view: the verse before or after the one on screen, live; false at either end of the chapter
export async function bibleFastStepLive(active: Parameters<typeof bibleFastSync>[0], direction: 1 | -1) {
    if (!bibleFastSync(active) || !current) return false

    const next = stepVerse(current, direction, await lastVerseOf(current))
    if (next.verses[0] === current.verses[direction === 1 ? current.verses.length - 1 : 0]) return false

    await show(next, true)
    return true
}

// every verse of the installed Bibles, for matching quoted text; null when the set of Bibles has not changed
export async function bibleFastAllVerses(known: string): Promise<{ ids: string; list: QuoteVerse[] } | null> {
    await ensureBundledBibles()
    const ids = localIds().filter((id) => !get(scriptures)[id].collection)
    if (ids.join() === known) return null
    const list: QuoteVerse[] = []
    for (const id of ids) {
        if (!(await loadJsonBible(id))) continue
        for (const b of (get(scripturesCache)[id]?.books || []) as any[]) for (const c of b.chapters || []) for (const v of c.verses || []) list.push({ book: Number(b.number), chapter: Number(c.number), verse: Number(v.number), text: v.text || v.value || "" })
    }
    return { ids: ids.join(), list }
}

// voice commands act on the verse that is on screen, which the operator may have changed by hand
export function bibleFastSync(active: { id?: string; reference?: { book: number | string; chapters: (number | string)[]; verses: (number | string)[][] } } | null): boolean {
    const r = active?.reference
    const verses = (r?.verses?.[0] || []).map(Number).filter(Boolean)
    if (!r || !verses.length) return false
    current = { book: Number(r.book), chapter: Number(r.chapters[0]), verses }
    // keep the translation that is on the screen, not the one being browsed
    if (active?.id && usableIds().includes(active.id)) setDrawerTabData("scripture", active.id)
    return true
}

const VERSION_NAMES: Record<string, RegExp> = {
    kjv: /king james|\bkjv\b/i,
    nkjv: /new king james|\bnkjv\b/i,
    niv: /new international|\bniv\b/i,
    csb: /christian standard|\bcsb\b/i,
    tagalog: /dating biblia|tagalog|\badb/i,
    english: /king james|english|\bkjv\b/i,
    bsb: /berean|\bbsb\b/i,
    web: /world english|\bweb\b/i,
    rv1909: /reina.?valera|\brv1909\b|\brvr\b/i,
    mbbtag: /magandang balita|\bmbb/i
}

// same verse in another INSTALLED (or accessible online) Bible; returns why not, or "" when done
export async function bibleFastVersion(want: string): Promise<string> {
    const pattern = VERSION_NAMES[want] || new RegExp(`\\b${want}\\b`, "i")
    const id = usableIds().find((a) => pattern.test(`${get(scriptures)[a].customName || ""} ${get(scriptures)[a].name}`))
    if (!id) return `${want.toUpperCase()} is not installed`
    setDrawerTabData("scripture", id)
    if (current) await show(current, bibleFastGoesLive(), true)
    return ""
}

export async function bibleFastCycleTranslation() {
    const ids = usableIds()
    if (ids.length < 2) return
    const next = ids[(ids.indexOf(activeTranslation()) + 1) % ids.length]
    setDrawerTabData("scripture", next)
    if (current) await show(current, bibleFastGoesLive())
}
