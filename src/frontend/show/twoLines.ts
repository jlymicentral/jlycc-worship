// Every song slide shows 2 lines. Pure (no stores), shared by new song, import, API and the library action.
import { uid } from "uid"
import type { Item, Line, Show, Slide } from "../../types/Show"
import type { Categories } from "../../types/Tabs"

const MAX = 2
export const SONG_TEMPLATE = "mwSong"
export const SONG_STYLE = "font-family: 'Montserrat';font-weight: bold;color: #FFFFFF;text-shadow: 2px 2px 10px rgb(0 0 0 / 80%);"

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value))

const SONG_GROUP = /^(pre[-_ ]?)?(verse|chorus|bridge)/i

/** unlabeled: what a show without a category is; by default a song only if it has a verse, chorus or bridge. */
export function isSongShow(show: Show, categories: Categories, unlabeled?: boolean) {
    if (show.reference) return false
    const category = show.category
    if (category) return category === "song" || category === "songs" || categories[category]?.icon === "song"
    return unlabeled ?? Object.values(show.slides || {}).some((slide) => SONG_GROUP.test(slide?.globalGroup || slide?.group || ""))
}

const isText = (item: Item) => (item.type || "text") === "text" && !!item.lines
const hasContent = (line: Line) => !!line.chords?.length || !!line.text?.some((t) => t.value?.trim())
const itemsOf = (slide: Slide) => slide.items || []
const content = (item: Item) => (item && isText(item) ? item.lines!.filter(hasContent) : [])
const lineCount = (slide: Slide) => Math.max(0, ...itemsOf(slide).map((item) => content(item).length))

// what two slides must share to have their lines joined
const shape = (slide: Slide) => JSON.stringify([slide.settings || {}, itemsOf(slide).map((item) => (isText(item) ? { ...item, id: null, lines: null, autoFontSize: null } : item))])

export function twoLineShow(input: Show, makeId: () => string = () => uid()) {
    if (input.locked) return { show: input, changed: false }
    const max = input.settings?.linesPerSlide || MAX
    const show: Show = copy(input)
    let changed = false

    // per-occurrence data of child slides (disabled, actions, backgrounds...)
    const layoutSlides = Object.values(show.layouts || {}).flatMap((layout) => layout.slides || [])
    const childData = (id: string) => layoutSlides.filter((a) => a.children?.[id])

    Object.entries(show.slides || {}).forEach(([parentId, parent]) => {
        if (!parent || parent.group === null) return
        const ids = [parentId, ...(parent.children || []).filter((id) => show.slides[id])]

        // neighbours that can be joined
        const runs: string[][] = []
        ids.forEach((id, i) => {
            const slide = show.slides[id]
            const previous = i ? show.slides[ids[i - 1]] : null
            const joins = !!previous && !previous.locked && !slide.locked && lineCount(previous) > 0 && lineCount(slide) > 0 && !slide.notes && !previous.notes && !childData(id).length && !childData(ids[i - 1]).length && shape(previous) === shape(slide)
            if (joins) runs[runs.length - 1].push(id)
            else runs.push([id])
        })

        const newIds = runs.flatMap((run) => repack(run, parentId))
        const children = newIds.slice(1)
        // repack replaces slide objects, so look the parent up again
        if (children.length) show.slides[parentId].children = children
        else delete show.slides[parentId].children
    })

    return { show: changed ? show : input, changed }

    function repack(run: string[], parentId: string): string[] {
        const slides = run.map((id) => show.slides[id])
        if (slides[0].locked) return run

        const conforms = slides.every((slide, i) => itemsOf(slide).every((item) => !isText(item) || (item.lines!.length <= max && (i === slides.length - 1 || !content(item).length || content(item).length === max))))
        if (conforms) return run

        const all = itemsOf(slides[0]).map((_, i) => slides.flatMap((slide) => content(itemsOf(slide)[i])))
        // a short box that repeats on every slide (a caption) stays on every slide
        const fixed = itemsOf(slides[0]).map((_, i) => {
            const own = content(itemsOf(slides[0])[i])
            const same = slides.length > 1 && slides.every((slide) => JSON.stringify(content(itemsOf(slide)[i])) === JSON.stringify(own))
            const longest = Math.max(...all.map((lines, j) => (j === i ? 0 : lines.length)))
            return same && own.length <= max && longest > max ? own : null
        })
        const count = Math.max(1, ...all.map((lines, i) => (fixed[i] ? 1 : Math.ceil(lines.length / max))))

        const result: string[] = []
        for (let part = 0; part < count; part++) {
            const id = run[part] || makeId()
            const base = slides[Math.min(part, slides.length - 1)]
            const items = itemsOf(slides[0]).map((item, i) => {
                if (!isText(item)) return copy(item)
                let lines = fixed[i] || all[i].slice(part * max, (part + 1) * max)
                if (!lines.length) lines = [{ align: item.lines![0]?.align || "", text: [{ value: "", style: item.lines![0]?.text?.[0]?.style || "" }] }]
                const next = copy({ ...item, lines })
                delete next.autoFontSize
                return next
            })

            if (run[part]) show.slides[id] = { ...base, items }
            else {
                show.slides[id] = { group: null, color: null, settings: copy(base.settings || {}), notes: "", items }
                const source = run[run.length - 1]
                // a disabled slide stays disabled after the split
                layoutSlides.forEach((entry) => {
                    const data = source === parentId ? entry.id === source && entry : entry.children?.[source]
                    if (data && data.disabled) entry.children = { ...entry.children, [id]: { disabled: true } }
                })
            }
            result.push(id)
        }

        run.slice(count).forEach((id) => delete show.slides[id])
        changed = true
        return result
    }
}

/** A new show on the plain default gets the song look, so it must not start with another one. */
export function takesSongLook(show: Show, categories: Categories) {
    const template = show.settings?.template
    return (!template || template === "default" || template === SONG_TEMPLATE) && isSongShow(show, categories, true)
}

/** A newly made or foreign-format imported show. quickLyrics: typed or pasted as a song, so no category needed. */
export function prepareSongShow(input: Show, categories: Categories, quickLyrics = false): Show {
    if (input.locked || !isSongShow(input, categories, quickLyrics || undefined)) return input

    const split = twoLineShow(input).show
    const show = copy(split)
    const texts = Object.values(show.slides || {}).flatMap((slide) => (slide.items || []).filter(isText).flatMap((item) => item.lines!.flatMap((line) => line.text || [])))
    // only the plain default is replaced: a picked template, or styles without a template, stay
    const template = show.settings?.template
    if (template === "default" || (!template && !texts.some((text) => text.style))) show.settings = { ...show.settings, template: SONG_TEMPLATE }
    texts.forEach((text) => (text.style ||= SONG_STYLE))
    return show
}

// Existing library (operator-started only)

export interface TwoLineBackup {
    id: string
    before: Show
    after: string
}

const fingerprint = (show: Show) => JSON.stringify([show.slides, show.layouts])

export function planTwoLines(library: { [id: string]: Show }, categories: Categories) {
    return Object.entries(library).flatMap(([id, before]) => {
        if (!before || before.locked || !isSongShow(before, categories)) return []
        const { show: after, changed } = twoLineShow(before)
        return changed ? [{ id, before, after }] : []
    })
}

export const backupOf = (changes: { id: string; before: Show; after: Show }[]): TwoLineBackup[] => changes.map(({ id, before, after }) => ({ id, before, after: fingerprint(after) }))

/** Restore only shows still exactly as the split left them, so later edits are never overwritten. */
export function planUndo(library: { [id: string]: Show }, backup: TwoLineBackup[]) {
    const restore = backup.filter((a) => library[a.id] && fingerprint(library[a.id]) === a.after).map((a) => ({ id: a.id, show: a.before }))
    return { restore, skipped: backup.length - restore.length }
}
