import type { Bible } from "json-bible/lib/Bible"
import type { BibleCategories } from "../../../../types/Tabs"
import { VERSES } from "./verses"

/** Reference for the local calendar day: the same date gives the same verse every year. */
export function votdFor(date: Date): string {
    // count in a leap year, so February 29 has its own verse and later dates do not shift
    const day = (Date.UTC(2024, date.getMonth(), date.getDate()) - Date.UTC(2024, 0, 1)) / 86400000
    return VERSES[day]
}

/** Bibles to try, best first: the one in use, the first installed, KJV, then the others. */
export function getBibleOrder(scriptures: { [id: string]: BibleCategories }, activeId: string): string[] {
    const defaultId = scriptures[activeId]?.collection?.versions?.[0] || activeId
    const installed = Object.keys(scriptures).filter((id) => !scriptures[id].api && !scriptures[id].collection)
    return [...new Set([defaultId, installed[0], "kjv", ...installed])].filter((id) => installed.includes(id))
}

/** Raw text and the Bible's own book name, or null if this Bible does not have every verse. */
export function getVerses(bible: Bible, ref: { book: number; chapter: number; verses: number[] }) {
    const book = bible.books.find((a) => Number(a.number) === ref.book)
    const chapter = book?.chapters.find((a) => Number(a.number) === ref.chapter)
    const verses = ref.verses.map((n) => chapter?.verses.find((a) => Number(a.number) === n || (a.endNumber && n > Number(a.number) && n <= Number(a.endNumber))))
    if (!book || verses.some((a) => !a?.text)) return null
    return { bookName: book.name, text: [...new Set(verses)].map((a) => a!.text).join(" ") }
}
