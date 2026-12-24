import { get, writable } from "svelte/store"
import { defaultBibleBookNames } from "../../../converters/bibleReference"
import { parseBibleQuery, stepVerse, type BibleQuery } from "../../../converters/bibleQuery"
import { activeDrawerTab, activeScripture, drawerTabsData, openScripture, scriptures, special } from "../../../stores"
import { setDrawerTabData } from "../../helpers/historyHelpers"
import { loadJsonBible, playScripture } from "./scripture"

// Ctrl+B: type a reference, Enter, and it is on the output. Arrow keys step verses, Tab cycles the translation.

export const bibleFastOpen = writable(false)
export const bibleFastStatus = writable<{ text: string; ms: number | null; error: boolean }>({ text: "", ms: null, error: false })

let current: BibleQuery | null = null

export const bibleFastGoesLive = () => get(special).bibleFastLive !== false

function setStatus(text: string, ms: number | null = null, error = false) {
    bibleFastStatus.set({ text, ms, error })
}

function activeTranslation() {
    const ids = Object.keys(get(scriptures))
    const tab = get(drawerTabsData).scripture?.activeSubTab || ""
    return ids.includes(tab) ? tab : ids[0] || ""
}

// shows the reference; live = straight to the output, otherwise it only opens in the Bible tab as preview
async function show(query: BibleQuery, live: boolean) {
    const id = activeTranslation()
    if (!id) return setStatus("No Bible installed yet. Add one in the Scripture tab.", null, true)

    const started = performance.now()
    if (get(drawerTabsData).scripture?.activeSubTab !== id) setDrawerTabData("scripture", id)
    const verses = query.verses.length ? query.verses : [1]
    current = { ...query, verses }

    if (live) {
        activeScripture.set({ id, reference: { book: query.book, chapters: [query.chapter], verses: [verses] } })
        await playScripture()
    } else {
        activeDrawerTab.set("scripture")
        openScripture.set({ book: query.book, chapter: query.chapter, verses: [verses], play: false })
    }

    const ms = Math.round(performance.now() - started)
    setStatus(`${get(scriptures)[id]?.customName || get(scriptures)[id]?.name || id}: ${defaultBibleBookNames[query.book]} ${query.chapter}:${verses[0]}${verses.length > 1 ? "-" + verses[verses.length - 1] : ""}`, ms)
}

export async function bibleFastEnter(text: string, live = bibleFastGoesLive()) {
    const query = parseBibleQuery(text)
    if (!query) return setStatus("Not a Bible reference. Try: john 3:16, 1 cor 13:4-7, Juan 3:16", null, true)
    await show(query, live)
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

export async function bibleFastStep(direction: 1 | -1) {
    if (!current) return
    const next = stepVerse(current, direction, await lastVerseOf(current))
    await show(next, bibleFastGoesLive())
}

export async function bibleFastCycleTranslation() {
    const ids = Object.keys(get(scriptures))
    if (ids.length < 2) return
    const next = ids[(ids.indexOf(activeTranslation()) + 1) % ids.length]
    setDrawerTabData("scripture", next)
    if (current) await show(current, bibleFastGoesLive())
}
