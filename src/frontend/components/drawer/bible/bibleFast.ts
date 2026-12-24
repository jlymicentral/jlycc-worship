import { get, writable } from "svelte/store"
import { defaultBibleBookNames } from "../../../converters/bibleReference"
import { parseBibleQuery, stepVerse, type BibleQuery } from "../../../converters/bibleQuery"
import { activeDrawerTab, activeScripture, drawerTabsData, openScripture, scriptures, special } from "../../../stores"
import { setDrawerTabData } from "../../helpers/historyHelpers"
import { ensureBundledBibles, loadJsonBible, playScripture } from "./scripture"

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

function activeTranslation() {
    const ids = localIds()
    const tab = get(drawerTabsData).scripture?.activeSubTab || ""
    return ids.includes(tab) ? tab : ids[0] || ""
}

// shows the reference; live = straight to the output, otherwise it only opens in the Bible tab as preview
async function show(query: BibleQuery, live: boolean) {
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
        if (!(await playScripture())) return setStatus("Could not show on screen. Check the output is on and not locked.", null, true)
    } else {
        activeDrawerTab.set("scripture")
        openScripture.set({ book: query.book, chapter: query.chapter, verses: [verses], play: false })
    }

    const ms = Math.round(performance.now() - started)
    setStatus(`${get(scriptures)[id]?.customName || get(scriptures)[id]?.name || id}: ${defaultBibleBookNames[query.book]} ${query.chapter}:${verses[0]}${verses.length > 1 ? "-" + verses[verses.length - 1] : ""}`, ms)
}

// true when the reference was put on the screen (or opened as preview)
export async function bibleFastEnter(text: string, live = bibleFastGoesLive()): Promise<boolean> {
    const query = parseBibleQuery(text)
    if (!query) {
        setStatus("Not a Bible reference. Try: john 3:16, 1 cor 13:4-7, Juan 3:16", null, true)
        return false
    }
    await show(query, live)
    return !get(bibleFastStatus).error
}

// Enter in the box: a good reference goes out and the box STAYS open with the text selected, so the arrow keys and Tab
// keep stepping and typing replaces it. The query is never touched here, so a quick reopen cannot mix old and new text.
export async function bibleFastSubmit(): Promise<boolean> {
    const ok = await bibleFastEnter(get(bibleFastQuery))
    if (ok) bibleFastSelectTick.update((a) => a + 1)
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

export async function bibleFastStep(direction: 1 | -1) {
    if (!current) return
    const next = stepVerse(current, direction, await lastVerseOf(current))
    await show(next, bibleFastGoesLive())
}

export async function bibleFastCycleTranslation() {
    const ids = localIds()
    if (ids.length < 2) return
    const next = ids[(ids.indexOf(activeTranslation()) + 1) % ids.length]
    setDrawerTabData("scripture", next)
    if (current) await show(current, bibleFastGoesLive())
}
