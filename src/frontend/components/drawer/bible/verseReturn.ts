// Preaching over a slide: after the verse has been read, go back to that slide. Pure timing and word matching.
import { words } from "./voice"

export const READ_SILENCE_MS = 10_000 // the verse was being read, then speech stopped matching it this long
export const UNREAD_MS = 30_000 // the verse was never read aloud

const RUN = 3 // words in a row of the verse that count as reading it (fewer for a shorter verse)

export function createVerseReturn<T>() {
    let pending: { target: T; shown: string; verse: string[]; text: string; said: string[]; back: (target: T, shown: string) => void } | null = null
    let timer: ReturnType<typeof setTimeout> | undefined

    const wait = (ms: number) => {
        clearTimeout(timer)
        timer = setTimeout(() => {
            const due = pending
            pending = null
            due?.back(due.target, due.shown)
        }, ms)
    }
    const cancel = () => {
        clearTimeout(timer)
        pending = null
    }

    return {
        cancel,
        // `shown` identifies what is on screen now; `read` = the verse is already being read
        arm(target: T, shown: string, verseText: string, read: boolean, back: (target: T, shown: string) => void) {
            const verse = words(verseText)
            pending = { target, shown, verse, text: ` ${verse.join(" ")} `, said: [], back }
            wait(read ? READ_SILENCE_MS : UNREAD_MS)
        },
        current: () => pending,
        hear(fragment: string, glue = false) {
            if (!pending?.verse.length) return
            const added = words(fragment)
            const said = pending.said
            if (glue && added.length && said.length) said[said.length - 1] += added.shift()
            const before = said.length
            said.push(...added)
            const run = Math.min(RUN, pending.verse.length)
            // only runs that end in the new words, so one match cannot count twice
            for (let end = Math.max(run, before + 1); end <= said.length; end++) {
                if (!pending.text.includes(` ${said.slice(end - run, end).join(" ")} `)) continue
                wait(READ_SILENCE_MS)
                break
            }
            pending.said = said.slice(-12)
        }
    }
}
