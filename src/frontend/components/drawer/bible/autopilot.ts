import { get, writable } from "svelte/store"
import { blackoutActive, failSafeActive, logoActive } from "../../output/failSafe"
import { clearAll } from "../../output/clear"
import { selectSlideByIndex } from "../../actions/apiHelper"
import { loadShows } from "../../helpers/setShow"
import { _show } from "../../helpers/shows"
import { activeProject, ai, categories, outLocked, outputs, projects, shows, showsCache } from "../../../stores"
import { newToast } from "../../../utils/common"
import { isSongShow } from "../../../show/twoLines"
import { createAutopilot, toDetectFn, type AutopilotEvent, type SongInput } from "./autopilotCore"
import { bibleFastAllVerses, bibleFastEnter, bibleFastStep, bibleFastSync, bibleFastVersion } from "./bibleFast"
import { detectionLanguage, detectProgressiveHint, detectReferences, type ProgressiveBibleHint } from "./listenDetector"
import { listenStore, noteUnrecognisedTranscript } from "./listenStore"
import { createVerseReturn } from "./verseReturn"
import { createVerseAutoClear, matchesNextVerseReading } from "./readingFollow"
import { selectLineupEntries } from "./deckFollow"
import { buildSemanticIndex } from "./semanticMatch"
import { runInSlices } from "./slices"
import { buildQuoteIndex, createVoice, type QuoteVerse, type VoiceHit } from "./voice"

// Autopilot runtime: listens to transcript lines, decides with the pure brain, and either suggests or acts.
// Human override always wins: any real click or key pauses it, F9 turns it off, fail-safe blocks it.

export type AutopilotMode = "off" | "suggest" | "auto"
export const MANUAL_PAUSE_MS = 30_000

// voice commands, and `suggest` = not sure enough to put on screen by itself
export type LiveEvent = (AutopilotEvent | { kind: "step"; at: number; dir: 1 | -1 } | { kind: "slide_step"; at: number; dir: 1 | -1 } | { kind: "version"; at: number; want: string }) & { suggest?: boolean; quoted?: boolean }

export interface AutopilotLogEntry {
    id: number
    at: number // Date.now()
    kind: LiveEvent["kind"] | "return"
    label: string
    status: "done" | "suggested" | "skipped" | "undone" | "test"
    reason?: string
    undo?: () => void
}
export interface AutopilotSuggestion {
    id: number
    event: LiveEvent
    label: string
}

export const autopilotMode = writable<AutopilotMode>("off") // "off" is for this session only; suggest/auto is remembered in $ai
export const autopilotPausedUntil = writable(0)
export const autopilotLog = writable<AutopilotLogEntry[]>([])
export const autopilotSuggestion = writable<AutopilotSuggestion | null>(null)
export const progressiveBibleHint = writable<ProgressiveBibleHint | null>(null)
export const autopilotPanelOpen = writable(false)
export const heldVerseReturn = writable<{ label: string } | null>(null)

// the brain follows songs; verses and commands come from the voice module, which joins the streamed words
const brain = createAutopilot({ detect: () => null })
const liveDetect = toDetectFn(detectReferences, undefined, () => detectionLanguage(get(listenStore).config.language))
const voice = createVoice({ detect: liveDetect })
ai.subscribe((a) => voice.setCustomPhrases(a?.stt?.customVoicePhrases))
let held: ReturnType<typeof setTimeout> | null = null
let heldMs = 0
let quotesFor = ""
let allVerses: QuoteVerse[] = []
const verseReturn = createVerseReturn<NonNullable<OutSlide>>()
const verseAutoClear = createVerseAutoClear()
let nextId = 1
let songsLoadedFor: string | null = null
let songsRun = 0

function addLog(entry: Omit<AutopilotLogEntry, "id" | "at">) {
    const full = { id: nextId++, at: Date.now(), ...entry }
    autopilotLog.update((a) => [full, ...a].slice(0, 40))
    return full
}

export function labelOf(e: LiveEvent): string {
    if (e.kind === "step") return e.dir > 0 ? "Next verse" : "Previous verse"
    if (e.kind === "slide_step") return e.dir > 0 ? "Next slide" : "Previous slide"
    if (e.kind === "version") return `Version: ${e.want.toUpperCase()}`
    if (e.kind === "verse") return e.reference
    if (e.kind === "song") return `${e.name}, slide ${e.slide + 1}`
    return "Clear the screen"
}

function cancelHeldReturn() {
    verseReturn.cancel()
    verseAutoClear.cancel()
    heldVerseReturn.set(null)
}

export function setAutopilotMode(mode: AutopilotMode) {
    autopilotMode.set(mode)
    autopilotSuggestion.set(null)
    lastActionSig = null
    cancelHeld()
    cancelHeldReturn()
    if (mode === "off") return
    if (get(ai).autopilotMode !== mode) ai.update((a) => ({ ...a, autopilotMode: mode }))
    autopilotPausedUntil.set(0)
    brain.reset()
    voice.reset()
    void refreshAutopilotSongs()
    void refreshQuotes()
}

// at startup, after the profile is loaded; a profile with no saved choice auto-shows
export function restoreAutopilotMode() {
    setAutopilotMode(get(ai).autopilotMode || "auto")
}

// offline index of the installed Bibles, so quoted text finds its verse
// one build at a time: startup and the Listen button can both ask for it
let quotesBuild: Promise<void> | null = null
function refreshQuotes() {
    quotesBuild ||= buildQuotes().finally(() => (quotesBuild = null))
    return quotesBuild
}

async function buildQuotes() {
    const verses = await bibleFastAllVerses(quotesFor)
    if (!verses) return
    allVerses = verses.list
    voice.setQuotes(await runInSlices(buildQuoteIndex(verses.list)))
    voice.setSemantic(await runInSlices(buildSemanticIndex(verses.list)))
    quotesFor = verses.ids
}

export function killAutopilot() {
    if (get(autopilotMode) === "off") return
    setAutopilotMode("off")
    newToast("Autopilot is off")
}

export function isAutopilotPaused(now = Date.now()) {
    return now < get(autopilotPausedUntil)
}

// a real person touched the app: autopilot waits 30 s (does NOT forget a held verse's return slide)
export function pauseForManualAction(now = Date.now()) {
    if (get(autopilotMode) === "off") return
    autopilotPausedUntil.set(now + MANUAL_PAUSE_MS)
    autopilotSuggestion.set(null)
}

// slide text in layout order, so slide numbers match what selectSlideByIndex expects
export function songSlides(id: string): string[] {
    const show = get(showsCache)[id]
    const refs = _show(id).layouts("active").ref()[0] || []
    if (!show) return []
    return refs.map((ref: any) => {
        const slide = show.slides?.[ref.id]
        const lines: string[] = []
        for (const item of slide?.items || []) for (const line of item?.lines || []) lines.push((line?.text || []).map((p: any) => p?.value || "").join(""))
        return lines.join("\n")
    })
}

// song follow stays inside the set list: the songs of the open project, or the whole library when it has none and is small
export const MAX_FOLLOWED_LIBRARY = 200
export async function refreshAutopilotSongs() {
    let entries = Object.entries(get(shows)).filter(([, s]: [string, any]) => !s.reference?.type && !s.private)
    const inProject = new Set((get(projects)[get(activeProject) || ""]?.shows || []).map((s) => s.id))
    const run = ++songsRun
    const planned = entries.filter(([id]) => inProject.has(id))
    await loadShows(planned.map(([id]) => id))
    const followDecks = Boolean(get(ai)?.stt?.followDecks)
    const lineup = selectLineupEntries(planned, isSong, followDecks)
    if (lineup.length) entries = lineup
    else if (entries.length > MAX_FOLLOWED_LIBRARY) entries = [] // following loads every song into memory
    const key = `${followDecks ? "decks:" : ""}${entries.map(([id]) => id).join()}`
    if (run !== songsRun || key === songsLoadedFor) return
    await loadShows(entries.map(([id]) => id))
    if (run !== songsRun) return // the lineup changed while loading
    songsLoadedFor = key
    const songs: SongInput[] = entries.map(([id, s]: [string, any]) => ({ id, name: s.name, slides: songSlides(id) })).filter((s) => s.slides.length)
    brain.setSongs(songs)
}

// opening another project or editing the lineup changes which songs are followed
const followLineup = () => {
    if (get(autopilotMode) !== "off") void refreshAutopilotSongs()
}
activeProject.subscribe(followLineup)
projects.subscribe(followLineup)

// what the first audience output shows now (id, layout, slide index): used to restore on Undo and to notice manual changes
type OutSlide = { id?: string; layout?: string; index?: number; scripture?: Parameters<typeof bibleFastSync>[0] } | null
export function currentOutSlide(): OutSlide {
    const first: any = Object.values(get(outputs)).find((o: any) => o.enabled && !o.stageOutput)
    const slide = first?.out?.slide
    return slide ? { id: slide.id, layout: slide.layout, index: slide.index, scripture: slide.scripture } : null
}
const sig = (s: OutSlide) => (s ? `${s.id}|${s.layout}|${s.index}` : "none")
let lastActionSig: string | null = null // output right after autopilot's last action
let restoredSig = "" // the sermon slide put back after a verse: it is the operator's, never cleared

function restoreOrClear(prev: OutSlide) {
    // a real song/show slide is put back; anything else (scripture, nothing) is cleared
    if (prev?.id && prev.index !== undefined && get(shows)[prev.id]) void selectSlideByIndex({ showId: prev.id, layoutId: prev.layout, index: prev.index })
    else clearAll(true)
}

async function perform(e: LiveEvent) {
    const prev = currentOutSlide()
    const finish = (entry: Omit<AutopilotLogEntry, "id" | "at">) => {
        lastActionSig = sig(currentOutSlide())
        return addLog(entry)
    }
    if (e.kind === "slide_step") {
        const onScreen = currentOutSlide()
        if (!onScreen?.id || onScreen.id === "temp" || onScreen.index === undefined) return addLog({ kind: e.kind, label: labelOf(e), status: "skipped", reason: "no slide on screen" })
        const nextIdx = Math.max(0, onScreen.index + e.dir)
        await selectSlideByIndex({ showId: onScreen.id, layoutId: onScreen.layout, index: nextIdx })
        return finish({ kind: e.kind, label: labelOf(e), status: "done", undo: () => restoreOrClear(prev) })
    }
    if (e.kind === "step" || e.kind === "version") {
        // both work on the verse that is on the screen now, however it got there
        const onScreen = currentOutSlide()
        if (onScreen?.id !== "temp" || !bibleFastSync(onScreen.scripture || null)) return addLog({ kind: e.kind, label: labelOf(e), status: "skipped", reason: "no verse on screen" })
        const problem = e.kind === "version" ? await bibleFastVersion(e.want) : (await bibleFastStep(e.dir, true), "")
        if (problem) {
            newToast(problem)
            return addLog({ kind: e.kind, label: labelOf(e), status: "skipped", reason: problem })
        }
        if (verseReturn.current()) armReturn(onScreen, false)
        return finish({ kind: e.kind, label: labelOf(e), status: "done", undo: () => restoreOrClear(prev) })
    }
    if (e.kind === "verse") {
        progressiveBibleHint.set(null)
        await bibleFastEnter(e.reference, true, true)
        armReturn(prev, !!e.quoted)
        const autoClearSec = Number(get(ai)?.stt?.verseAutoClearSec || 0)
        const shownSig = sig(currentOutSlide())
        if (autoClearSec > 0 && !verseReturn.current()) {
            verseAutoClear.arm(autoClearSec, () => {
                if (!screensBlocked() && sig(currentOutSlide()) === shownSig) {
                    clearAll(true)
                    addLog({ kind: "clear", label: `Auto-cleared after ${autoClearSec}s`, status: "done" })
                }
            })
        }
        return finish({ kind: "verse", label: labelOf(e), status: "done", undo: () => restoreOrClear(prev) })
    }
    if (e.kind === "song") {
        await selectSlideByIndex({ showId: e.songId, index: e.slide })
        return finish({ kind: "song", label: labelOf(e), status: "done", undo: () => restoreOrClear(prev) })
    }
    if (sig(currentOutSlide()) === restoredSig) return addLog({ kind: "clear", label: labelOf(e), status: "skipped", reason: "the slide was put back" })
    // the idle clear must not wipe something the operator put up by hand since autopilot's last action
    if (lastActionSig !== null && sig(currentOutSlide()) !== lastActionSig) return addLog({ kind: "clear", label: labelOf(e), status: "skipped", reason: "the screen was changed by hand" })
    clearAll(true)
    lastActionSig = sig(currentOutSlide())
    return addLog({ kind: "clear", label: labelOf(e), status: "done" })
}

// nothing may change behind a fail-safe logo, Black screen, or locked output
const screensBlocked = () => (get(outLocked) ? "output is locked" : get(failSafeActive) ? "fail-safe is on" : get(logoActive) ? "Logo is on" : get(blackoutActive) ? "Black is on" : "")

// verse and clear from one transcript line run one after the other, never in parallel
let queue: Promise<unknown> = Promise.resolve()
const enqueue = (fn: () => Promise<unknown>) => (queue = queue.then(fn).catch(() => {}))

// a song is a show in a song category, or one without a category that has a Verse, Chorus or Bridge group
function isSong(id: string) {
    const show = get(showsCache)[id]
    return !!show && isSongShow(show, get(categories))
}
const songOnScreen = () => isSong(currentOutSlide()?.id || "")

// what is on screen, down to the verse: a return only happens if nobody changed it
const screenKey = (s: OutSlide) => `${sig(s)}|${JSON.stringify(s?.scripture ?? null)}`

function verseText(s: OutSlide) {
    const r = s?.scripture?.reference
    const wanted = new Set((r?.verses?.[0] || []).map((v) => parseInt(String(v), 10)))
    return allVerses
        .filter((v) => v.book === Number(r?.book) && v.chapter === Number(r?.chapters[0]) && wanted.has(v.verse))
        .map((v) => v.text)
        .join(" ")
}

// a verse just went out over `prev`: remember the sermon slide to return to on operator click or Space. A second verse keeps the first slide.
function armReturn(prev: OutSlide, read: boolean) {
    const waiting = verseReturn.current()
    cancelHeldReturn()
    const now = currentOutSlide()
    if (get(autopilotMode) !== "auto" || now?.id !== "temp") return
    const show = get(shows)[prev?.id || ""]
    const slide = waiting && waiting.shown === screenKey(prev) ? waiting.target : show && !show.reference?.type && prev?.index !== undefined && !isSong(prev.id!) ? prev : null
    if (slide) {
        verseReturn.arm(slide, screenKey(now), verseText(now), read, goBack)
        heldVerseReturn.set({ label: get(shows)[slide.id || ""]?.name || "Preacher slide" })
    }
}

export function returnToPreacherSlide(): boolean {
    const waiting = verseReturn.current()
    if (!waiting) return false
    if (screensBlocked()) return false
    if (screenKey(currentOutSlide()) !== waiting.shown) {
        cancelHeldReturn()
        return false
    }
    heldVerseReturn.set(null)
    return verseReturn.trigger()
}

function goBack(slide: NonNullable<OutSlide>, shown: string) {
    if (screensBlocked() || screenKey(currentOutSlide()) !== shown) return
    void enqueue(async () => {
        await selectSlideByIndex({ showId: slide.id!, layoutId: slide.layout, index: slide.index! })
        restoredSig = sig(currentOutSlide())
        addLog({ kind: "return", label: "Back to the slide", status: "done" })
    })
}
// M3: fail-safe, Logo or Black block returnToPreacherSlide() while active, but do NOT forget the held preacher slide
// (if the operator toggles Black/fail-safe on and off, Back to slide [Space] still works)

async function handle(e: LiveEvent, dryRun = false) {
    const label = labelOf(e)
    if (dryRun) return addLog({ kind: e.kind, label, status: "test", reason: "test, nothing shown" })
    const mode = get(autopilotMode)
    if (mode === "off") return
    // a verse that was blocked can be said again
    if (e.kind === "verse" && (screensBlocked() || isAutopilotPaused())) voice.forget(e.key)
    // a blocked verse is not committed, so the pastor saying it again after the block is lifted still works
    const blocked = screensBlocked()
    if (blocked) return addLog({ kind: e.kind, label, status: "skipped", reason: blocked })
    if (isAutopilotPaused()) return addLog({ kind: e.kind, label, status: "skipped", reason: "paused after a manual action" })
    // praise and worship: a verse never replaces the lyrics, and silence never blanks them
    // when followDecks is ON and a sermon deck (non-song) is on screen, spoken Bible verses still take priority
    const activeId = currentOutSlide()?.id || ""
    const deckOnScreen = Boolean(get(ai)?.stt?.followDecks) && !!activeId && activeId !== "temp" && !isSong(activeId)
    if (mode === "suggest" || e.suggest || (e.kind === "verse" && (songOnScreen() || (brain.following(e.at) && !deckOnScreen)))) {
        const id = nextId++
        autopilotSuggestion.set({ id, event: e, label })
        addLog({ kind: e.kind, label, status: "suggested" })
        return
    }
    const keep = e.kind !== "clear" ? "" : songOnScreen() ? "a song is on screen" : verseReturn.current() ? "a verse is waiting to go back" : ""
    if (keep) return addLog({ kind: e.kind, label, status: "skipped", reason: keep })
    try {
        await perform(e)
    } catch (err: any) {
        addLog({ kind: e.kind, label, status: "skipped", reason: err?.message || "could not show it" })
    }
}

function toEvent(h: VoiceHit, at: number): LiveEvent {
    if (h.kind === "step") return { kind: "step", at, dir: h.dir, suggest: h.suggest }
    if (h.kind === "slide_step") return { kind: "slide_step", at, dir: h.dir, suggest: h.suggest }
    if (h.kind === "version") return { kind: "version", at, want: h.want, suggest: h.suggest }
    return { kind: "verse", at, reference: h.reference, key: h.key, confidence: h.confidence, suggest: h.suggest, quoted: h.quoted }
}

function dispatch(hits: VoiceHit[], at: number) {
    for (const h of hits) {
        if (h.kind === "verse" && h.hold) {
            heldMs = h.hold
            held = setTimeout(() => {
                voice.commit(h.key, Date.now())
                void enqueue(() => handle(toEvent(h, at)))
            }, h.hold)
        } else void enqueue(() => handle(toEvent(h, at)))
    }
}

function cancelHeld() {
    if (held) clearTimeout(held)
    held = null
}

// the one entry point for live speech (Transcript.push) and for the test sample
export function autopilotIngest(text: string, tSec = Date.now() / 1000, meta: { settled?: boolean; glue?: boolean } = { settled: true }) {
    if (get(autopilotMode) === "off") return
    cancelHeld()
    const hint = detectProgressiveHint(text, detectionLanguage(get(listenStore).config.language))
    if (hint) progressiveBibleHint.set(hint)
    verseReturn.hear(text, meta.glue)
    for (const e of brain.ingest(text, tSec)) void enqueue(() => handle(e))
    const voiceHits = voice.hear(text, { at: Date.now(), ...meta })
    dispatch(voiceHits, tSec)
    if (!voiceHits.some((h) => h.kind === "verse")) noteUnrecognisedTranscript(text, Date.now())

    // P1 #4: Follow the reading — when opt-in enabled and a Bible verse is live, advance to verse+1 if preacher reads into it
    if (!voiceHits.length && get(ai)?.stt?.followReading) {
        const onScreen = currentOutSlide()
        const ref = onScreen?.id === "temp" ? onScreen.scripture?.reference : null
        const curV = ref?.verses?.[0]?.length ? Number(ref.verses[0][ref.verses[0].length - 1]) : 0
        if (ref?.book && ref?.chapters?.[0] && curV > 0) {
            const nextVText = allVerses.find((v) => v.book === Number(ref.book) && v.chapter === Number(ref.chapters[0]) && v.verse === curV + 1)?.text
            if (nextVText && matchesNextVerseReading(text, nextVText)) {
                void enqueue(() => handle({ kind: "step", at: tSec, dir: 1, suggest: false }))
            }
        }
    }
}

// partial words: progressive book->chapter->verse preview (0 ms) + "next verse" commands
export function autopilotPeek(text: string) {
    if (get(autopilotMode) === "off" || !text) return
    const hint = detectProgressiveHint(text, detectionLanguage(get(listenStore).config.language))
    if (hint) progressiveBibleHint.set(hint)
    // the "teen" of "seventeen" is on its way: the held "seven" must not go out
    if (held && heldMs < 500 && /^t(e+n?|y)?$/i.test(text.trim())) cancelHeld()
    dispatch(voice.peek(text, Date.now()), Date.now() / 1000)
}

export async function acceptSuggestion() {
    const s = get(autopilotSuggestion)
    if (!s) return
    autopilotSuggestion.set(null)
    const blocked = screensBlocked()
    if (blocked) return void addLog({ kind: s.event.kind, label: s.label, status: "skipped", reason: blocked })
    await enqueue(() => perform(s.event))
}

export function dismissSuggestion() {
    autopilotSuggestion.set(null)
}

export function undoLogEntry(id: number) {
    cancelHeldReturn()
    autopilotLog.update((a) =>
        a.map((e) => {
            if (e.id !== id || !e.undo || e.status !== "done") return e
            e.undo()
            return { ...e, status: "undone" as const, undo: undefined }
        })
    )
}

// replay recorded lines through a separate brain, nothing is shown: lines are {s, t}
let replayBrain: ReturnType<typeof createAutopilot> | null = null
export function autopilotReplay(lines: { s: number; t: string }[], options: { start?: boolean } = {}) {
    if (!replayBrain || options.start) replayBrain = createAutopilot({ detect: liveDetect })
    const out: { at: number; kind: string; label: string }[] = []
    for (const l of lines) {
        for (const e of replayBrain.ingest(String(l.t ?? ""), Number(l.s) || 0)) {
            out.push({ at: e.at, kind: e.kind, label: labelOf(e) })
            void handle(e, true)
        }
    }
    return out
}

export function autopilotStatus() {
    return {
        mode: get(autopilotMode),
        pausedForSec: Math.max(0, Math.ceil((get(autopilotPausedUntil) - Date.now()) / 1000)),
        failSafe: get(failSafeActive),
        pendingSuggestion: get(autopilotSuggestion)?.label || null,
        recent: get(autopilotLog)
            .slice(0, 5)
            .map((e) => ({ label: e.label, status: e.status, reason: e.reason || "" }))
    }
}

// manual override: only real (trusted) input counts, never the keys that drive autopilot itself
export function watchManualInput(target: Window = window) {
    const ignore = (e: Event) => !e.isTrusted || !!(e.target as HTMLElement | null)?.closest?.("[data-autopilot]")
    const isTypingTarget = (el: HTMLElement | null) => !!el?.closest?.("input, textarea, select, [contenteditable]")
    const key = (e: KeyboardEvent) => {
        if (ignore(e) || ["Shift", "Control", "Alt", "Meta", "F7", "F9"].includes(e.key)) return
        if (e.key === " " && verseReturn.current() && !isTypingTarget(e.target as HTMLElement | null)) {
            e.preventDefault()
            e.stopPropagation()
            returnToPreacherSlide()
            return
        }
        pauseForManualAction()
    }
    const click = (e: Event) => ignore(e) || pauseForManualAction()
    target.addEventListener("keydown", key, true)
    target.addEventListener("pointerdown", click, true)
    return () => {
        target.removeEventListener("keydown", key, true)
        target.removeEventListener("pointerdown", click, true)
    }
}
