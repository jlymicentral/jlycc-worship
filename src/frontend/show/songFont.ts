// One look for a whole song. Pure (no stores).
import type { Item, Show } from "../../types/Show"

export interface SongFont {
    family: string // CSS family, "" keeps the song's own
    size: number
    color?: string // "#rrggbb"; unset keeps the song's own, like everything below
    align?: "left" | "center" | "right"
    vertical?: "flex-start" | "center" | "flex-end"
    lineHeight?: number
    uppercase?: boolean
    shadow?: boolean
    outline?: number // px, 0 takes an outline off
    box?: { color: string; opacity: number } // behind the text area, opacity 0 to 100
}

export const DEFAULT_SIZE = 100
export const clampSize = (size: number) => Math.min(300, Math.max(30, Math.round(size) || DEFAULT_SIZE))

type Changes = { [key: string]: string | undefined }
type Saved = { [slot: string]: { [key: string]: string | null } }

const rgba = (hex: string, opacity: number) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(" ")} / ${opacity / 100})`

function changesFor(look: SongFont | null) {
    const outline = look?.outline
    const text: Changes = {
        "font-family": look?.family || undefined,
        "font-size": look ? `${look.size}px` : undefined,
        color: look?.color,
        "text-transform": look?.uppercase ? "uppercase" : undefined,
        "text-shadow": look?.shadow === undefined ? undefined : look.shadow ? "2px 2px 10px rgb(0 0 0 / 80%)" : "none",
        "-webkit-text-stroke-width": outline === undefined ? undefined : `${outline}px`,
        "-webkit-text-stroke-color": outline ? "#000000" : undefined,
        "paint-order": outline ? "stroke fill" : undefined
    }
    const line: Changes = { "text-align": look?.align, "line-height": look?.lineHeight ? String(look.lineHeight) : undefined }
    const block: Changes = { "align-items": look?.vertical }
    const box: Changes = { "background-color": look?.box ? rgba(look.box.color, look.box.opacity) : undefined }
    return { text, line, block, box }
}

/**
 * Sets the chosen keys and puts every other key this look once changed back to what it was.
 * saved keeps the value from before the first change (null: the key was not there).
 */
function patch(style: string, changes: Changes, saved: Saved, slot: string) {
    const list = style
        .split(";")
        .filter((a) => a.trim())
        .map((a) => [a.split(":")[0].trim(), a.slice(a.indexOf(":") + 1).trim()])
    const before = saved[slot] || {}
    Object.entries(changes).forEach(([key, value]) => {
        const at = list.findIndex((a) => a[0] === key)
        if (value !== undefined) {
            if (!(key in before)) before[key] = at < 0 ? null : list[at][1]
        } else {
            if (!(key in before)) return
            value = before[key] ?? undefined
            delete before[key]
        }
        if (value === undefined) {
            if (at >= 0) list.splice(at, 1)
        } else if (at >= 0) list[at][1] = value
        else list.push([key, value])
    })
    if (Object.keys(before).length) saved[slot] = before
    else delete saved[slot]
    return list.map(([key, value]) => `${key}: ${value};`).join("")
}

export type Measure = (word: string, family: string, size: number) => number

const measureWord: Measure = (word, family, size) => {
    const context = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d")
    if (!context) return word.length * size * 0.65 // tests have no canvas
    context.font = `bold ${size}px ${family || "sans-serif"}`
    return context.measureText(word).width
}

/** The chosen size, lowered only where its longest word is wider than the box, so no word is split or cut off. */
function wordSafeSize(item: Item, look: SongFont, measure: Measure) {
    const width = Number(/(?:^|;)\s*width:\s*([\d.]+)px/.exec(item.style || "")?.[1]) || 1820
    const widest = Math.max(
        0,
        ...item.lines!.flatMap((line) =>
            (line.text || []).flatMap((part) => {
                const family = look.family || /font-family:\s*([^;]+)/.exec(part.style || "")?.[1] || ""
                return (part.value || "").split(/\s+/).map((word) => measure(look.uppercase ? word.toUpperCase() : word, family, look.size))
            })
        )
    )
    return widest > width * 0.96 ? Math.floor((look.size * width * 0.96) / widest) : look.size
}

function styleItem(item: Item, chosen: SongFont | null, measure: Measure) {
    const look = chosen && { ...chosen, size: wordSafeSize(item, chosen, measure) }
    const { text, line, block, box } = changesFor(look)
    const saved: Saved = item.beforeSongLook || {}

    item.style = patch(item.style || "", box, saved, "box")
    item.align = patch(item.align || "", block, saved, "block")
    item.lines!.forEach((a, i) => {
        a.align = patch(a.align || "", line, saved, `line${i}`)
        a.text?.forEach((part, j) => (part.style = patch(part.style || "", text, saved, `text${i}.${j}`)))
    })

    // the chosen size wins: auto size is off while the song has its own look
    if (look) {
        saved.fit ||= { textFit: item.textFit ?? null }
        item.textFit = "none"
        delete item.autoFontSize
    } else if (saved.fit) {
        if (saved.fit.textFit === null) delete item.textFit
        else item.textFit = saved.fit.textFit as Item["textFit"]
        delete saved.fit
    }

    if (Object.keys(saved).length) item.beforeSongLook = saved
    else delete item.beforeSongLook
}

/** Which slides an apply reaches. No slideIds: the whole song, leaving slides that have their own choice. */
export interface Scope {
    slideIds?: string[]
    replaceOwn?: boolean
}

type Own = "ownFont" | "ownAnimation"

/** Runs change on every slide in scope and remembers that a slide was styled on its own. */
function eachInScope(show: Show, scope: Scope, own: Own, change: (slide: Show["slides"][string]) => void) {
    Object.entries(show.slides || {}).forEach(([id, slide]) => {
        const chosen = scope.slideIds?.includes(id)
        if (scope.slideIds ? !chosen : slide.settings?.[own] && !scope.replaceOwn) return
        change(slide)
        if (chosen) slide.settings = { ...slide.settings, [own]: true }
        else if (slide.settings?.[own]) delete slide.settings[own]
    })
}

export const hasOwnStyle = (show: Show) => Object.values(show.slides || {}).some((slide) => slide.settings?.ownFont || slide.settings?.ownAnimation)

/** Puts the look on the text boxes of a song. null takes it off again, back to the screen look. */
export function withSongFont(input: Show, font: SongFont | null, measure: Measure = measureWord, scope: Scope = {}): Show {
    const show: Show = JSON.parse(JSON.stringify(input))
    eachInScope(show, scope, "ownFont", (slide) => (slide.items || []).forEach((item) => (item.type || "text") === "text" && item.lines && styleItem(item, font, measure)))
    if (scope.slideIds) return show

    show.settings = { ...show.settings }
    if (font) show.settings.songFont = font
    else delete show.settings.songFont
    return show
}

export interface SongAnimation {
    type: string // a transitions.ts type
    duration: number
}

/** Animation between slides, for a song or some of its slides. null: the screen default. */
export function withSongAnimation(input: Show, animation: SongAnimation | null, scope: Scope = {}): Show {
    const show: Show = JSON.parse(JSON.stringify(input))
    eachInScope(show, scope, "ownAnimation", (slide) =>
        (slide.items || []).forEach((item) => {
            const actions = { ...item.actions }
            if (animation) actions.transition = { ...animation, easing: animation.type === "none" ? "linear" : "sine" } as any
            else delete actions.transition
            item.actions = actions
        })
    )
    return show
}

const px = (style: string, key: string, fallback: number) => Number(new RegExp(`(?:^|;)\\s*${key}:\\s*([0-9.]+)px`).exec(style)?.[1] || fallback)

/** True when some slide's lines, wrapped at this size, are taller than their box. measure: text width in px. */
export function songOverflows(show: Show, size: number, measure: (text: string) => number, lineHeight = 1.2) {
    return Object.values(show.slides || {}).some((slide) =>
        (slide.items || []).some((item) => {
            if (!item.lines) return false
            const width = px(item.style || "", "width", 1820)
            const rows = item.lines.reduce((sum, line) => sum + Math.max(1, Math.ceil(measure((line.text || []).map((a) => a.value).join("")) / width)), 0)
            return rows * size * lineHeight > px(item.style || "", "height", 904)
        })
    )
}

export interface SongLook {
    background?: string // slide color
    media?: { path: string; name: string } // picture or video behind the first slide
    transition?: string // "" keeps the screen default, "none" or a fade time in ms
}

/** Background and transition of a whole song. */
export function withSongLook(input: Show, look: SongLook, mediaId: string): Show {
    const show: Show = JSON.parse(JSON.stringify(input))
    Object.values(show.slides || {}).forEach((slide) => {
        if (look.background) slide.settings = { ...slide.settings, color: look.background }
        if (!look.transition) return
        if (slide.settings?.ownAnimation) return
        const transition = look.transition === "none" ? { type: "none", duration: 0, easing: "linear" } : { type: "fade", duration: Number(look.transition), easing: "sine" }
        ;(slide.items || []).forEach((item) => (item.actions = { ...item.actions, transition: transition as any }))
    })
    if (look.media) {
        show.media = { ...show.media, [mediaId]: { path: look.media.path, name: look.media.name } }
        Object.values(show.layouts || {}).forEach((layout) => layout.slides?.[0] && (layout.slides[0].background = mediaId))
    }
    return show
}
