<script lang="ts">
    // The band's view of the song library: the same song records as the projector, drawn as lead sheets.
    import { get } from "svelte/store"
    import { Main } from "../../../../types/IPC/Main"
    import { requestMain } from "../../../IPC/main"
    import { setTempShows } from "../../../converters/importHelpers"
    import { activePopup, categories, popupData, resized, shows, showsCache, textCache } from "../../../stores"
    import SplitHandle from "../../system/SplitHandle.svelte"
    import { clampResize, safeBoundsFor } from "../../../utils/resize"
    import { addChords, chordProToSong } from "../../../show/chordPro"
    import { findUnknownChordTokens, inlineChords } from "../../../show/chordSheet"
    import { applyKeepKeyToSheetMusic, effectiveSheetTranspose, LEAD_SHEET_CSS, leadSheet, leadSheetHtml } from "../../../show/leadSheet"
    import { transposeText } from "../../../utils/chordTranspose"
    import { newToast } from "../../../utils/common"
    import { showSearch } from "../../../utils/search"
    import { songList } from "../../../utils/songs"
    import { SHEET_EXTENSIONS, sheetKind } from "../../../show/sheetKind"
    import MediaPicker from "../../inputs/MediaPicker.svelte"
    import SheetMusic from "../../songs/SheetMusic.svelte"
    import { buildShowFromStructuredLyrics, findSameTitleSongs } from "../../../utils/ytSongLyrics"
    import { history } from "../../helpers/history"
    import { loadShows } from "../../helpers/setShow"
    import { getPlainEditorText } from "../../show/getTextEditor"
    import { saveSongEdit, setSongDetails } from "../../songs/lineUp"
    import { songEditData } from "../../songs/songsView"

    // split so the template compiler does not read it as this component's own style block
    const css = `<sty` + `le>${LEAD_SHEET_CSS}</sty` + `le>`

    let search = ""
    let staff = ""
    let id: string = $popupData.id || ""
    let transpose = 0
    let paper: "A4" | "Letter" = "A4"
    let editing: { lyrics: string; original: string; key: string; tempo: string; time: string } | null = null
    $: chordListBounds = safeBoundsFor("chordBookList", { width: typeof window !== "undefined" ? window.innerWidth : 1366, height: typeof window !== "undefined" ? window.innerHeight : 728 })
    $: chordListWidth = clampResize($resized.chordBookList ?? chordListBounds.defaultValue, chordListBounds)

    $: all = songList($shows, $categories)
    $: list = search.trim() && $textCache ? showSearch(search.trim(), all) : all
    $: if (!id && list[0]) id = list[0].id
    $: if (id) void loadShows([id])
    $: show = $showsCache[id]
    $: sheet = show ? leadSheet(show, transpose) : null
    // a staff moves with or without a written key
    // a removed sheet can leave an empty record behind
    $: sheetPath = show?.sheetMusic?.path || ""
    $: canTranspose = !!sheet?.key || ["abc", "musicxml"].includes(sheetPath ? sheetKind(sheetPath) : "")

    function open(songId: string) {
        id = songId
        transpose = 0
        editing = null
    }

    function edit() {
        if (!show) return
        const lyrics = getPlainEditorText(id)
        transpose = 0
        editing = { lyrics, original: lyrics, key: show.meta?.key || "", tempo: (show.meta as any)?.BPM || "", time: (show.meta as any)?.time || "" }
    }

    function save() {
        const before = get(showsCache)[id]
        if (!before || !editing || before.locked) return
        const inlined = inlineChords(editing.lyrics)
        const unknown = findUnknownChordTokens(inlined)
        const data = { ...songEditData(id, before, editing.original), lyrics: editing.lyrics, key: editing.key.trim() }
        saveSongEdit(data, inlined)
        setSongDetails(id, { name: data.title, author: data.artist, CCLI: data.ccli, key: data.key, BPM: editing.tempo.trim(), time: editing.time.trim() })
        if (unknown.length) newToast(`Kept unrecognized bracket marker(s) as chords: ${unknown.join(", ")}`)
        editing = null
    }

    function keepKey() {
        if (!show || show.locked || !sheet) return
        const step = transpose
        const lyrics = getPlainEditorText(id)
        const nextSheetMusic = applyKeepKeyToSheetMusic(show.sheetMusic, step)
        editing = { lyrics: transposeText(lyrics, step), original: lyrics, key: sheet.key, tempo: sheet.tempo, time: sheet.time }
        transpose = 0
        save()
        if (nextSheetMusic !== show.sheetMusic) {
            history({ id: "UPDATE", newData: { key: "sheetMusic", data: nextSheetMusic }, oldData: { id }, location: { page: "show", id: "show_key" } })
        }
    }

    function attach(path: string) {
        if (!show || show.locked) return
        const file = path ? { path, name: path.split(/[\\/]/).pop() || path } : null
        transpose = 0
        history({ id: "UPDATE", newData: { key: "sheetMusic", data: file }, oldData: { id }, location: { page: "show", id: "show_key" } })
    }

    async function savePdf() {
        if (!sheet) return
        const html = `<!doctype html><meta charset="utf-8"><sty` + `le>body{margin:0}${LEAD_SHEET_CSS}.ls{padding:0}</sty` + `le>${leadSheetHtml(sheet)}${sheetPath ? staff : ""}`
        const result = await requestMain(Main.LEAD_SHEET_PDF, { name: sheet.title, html, pageSize: paper })
        newToast(result?.path ? `Saved ${result.path}` : `Could not save the PDF. ${result?.error || ""}`)
    }

    // never overwrites: a song already here only gains chords on lines that have none
    async function importFiles(input: HTMLInputElement) {
        const counts = { added: 0, chorded: 0, skipped: 0 }
        const newShows: ReturnType<typeof buildShowFromStructuredLyrics>[] = []
        const unknownTokens = new Set<string>()
        let last = id
        for (const file of Array.from(input.files || [])) {
            if (file.size > 200_000) {
                counts.skipped++
                continue
            }
            const song = chordProToSong(await file.text())
            if (!song.title || !song.lyrics) {
                counts.skipped++
                continue
            }
            for (const token of findUnknownChordTokens(song.lyrics)) unknownTokens.add(token)
            const same = findSameTitleSongs(song.title, get(shows), get(textCache))[0]
            if (!same) {
                const pending = newShows.find((s) => s.show.name.trim().toLowerCase() === song.title.trim().toLowerCase())
                if (pending) {
                    const result = addChords(pending.show, song.lyrics)
                    if (!result.added) {
                        counts.skipped++
                        continue
                    }
                    pending.show = !pending.show.meta?.key && song.key ? { ...result.show, meta: { ...pending.show.meta, key: song.key } } : result.show
                    counts.chorded++
                    continue
                }
                const built = buildShowFromStructuredLyrics({ title: song.title, artist: song.author, lyrics: song.lyrics, category: "song", categories: get(categories) })
                built.show.meta = { ...built.show.meta, key: song.key, BPM: song.tempo, time: song.time } as any
                newShows.push(built)
                last = built.id
                counts.added++
                continue
            }
            await loadShows([same.id])
            const existing = get(showsCache)[same.id]
            const result = existing && !existing.locked ? addChords(existing, song.lyrics) : null
            if (!result?.added) {
                counts.skipped++
                continue
            }
            const next = !existing.meta?.key && song.key ? { ...result.show, meta: { ...existing.meta, key: song.key } } : result.show
            history({ id: "UPDATE", newData: { data: next }, oldData: { id: same.id }, location: { page: "show", id: "show_key" } })
            counts.chorded++
        }
        if (newShows.length) setTempShows(newShows, { suppressFinishedToast: true })
        input.value = ""
        // adding a song closes popups
        popupData.set({ id: last })
        activePopup.set("chord_book")
        const warning = unknownTokens.size ? ` Warning: unrecognized marker(s) stripped (${[...unknownTokens].slice(0, 6).join(", ")}).` : ""
        newToast(`Chord files: ${counts.added} new songs, chords added to ${counts.chorded}, ${counts.skipped} left as they were.${warning}`)
    }
</script>

<div class="book" style="grid-template-columns: {chordListWidth}px 6px minmax(0, 1fr)" data-testid="chord-book">
    <aside>
        <input type="search" aria-label="Search the chord book" placeholder="Search title or lyrics" bind:value={search} />
        <ul>
            {#each list.slice(0, 200) as song (song.id)}
                <li><button type="button" class:active={song.id === id} on:click={() => open(song.id)}>{song.name}</button></li>
            {/each}
        </ul>
        <label class="import">Import chord files (.cho)<input type="file" multiple accept=".cho,.chordpro,.crd,.pro,.txt" on:change={(e) => importFiles(e.currentTarget)} /></label>
    </aside>

    <SplitHandle id="chordBookList" orientation="vertical" bind:value={chordListWidth} defaultValue={chordListBounds.defaultValue} min={chordListBounds.min} max={chordListBounds.max} label="Resize Chord Book song list" />

    <section>
        {#if sheet}
            <div class="tools">
                {#if editing}
                    <button type="button" class="primary" on:click={save}>Save</button>
                    <button type="button" on:click={() => (editing = null)}>Cancel</button>
                    <label>Key <input aria-label="Key" size="4" bind:value={editing.key} /></label>
                    <label>Tempo (BPM) <input aria-label="Tempo" size="4" inputmode="numeric" bind:value={editing.tempo} /></label>
                    <label>Time <input aria-label="Time signature" size="4" placeholder="4/4" bind:value={editing.time} /></label>
                {:else}
                    <button type="button" disabled={show?.locked} on:click={edit}>Edit</button>
                    <span>Transpose</span>
                    <button type="button" aria-label="Transpose down" disabled={!canTranspose} on:click={() => (transpose -= 1)}>−</button>
                    <b>{transpose > 0 ? "+" : ""}{transpose}</b>
                    <button type="button" aria-label="Transpose up" disabled={!canTranspose} on:click={() => (transpose += 1)}>+</button>
                    {#if transpose && sheet.key}<button type="button" disabled={show?.locked} on:click={keepKey}>Save in this key</button>{/if}
                    {#if !canTranspose}<span class="hint">Add a key (Edit) to transpose.</span>{/if}
                    <select aria-label="Paper size" bind:value={paper}>
                        <option>A4</option>
                        <option>Letter</option>
                    </select>
                    <button type="button" class="primary" on:click={savePdf}>Save PDF to print</button>
                    {#if sheetPath}
                        <button type="button" disabled={show.locked} on:click={() => attach("")}>Remove sheet music</button>
                    {:else if !show?.locked}
                        <MediaPicker id="chord-book-sheet" title="Attach ABC, MusicXML, PDF or a picture" filter={{ name: "Sheet music", extensions: SHEET_EXTENSIONS }} on:picked={(e) => attach(e.detail)}>Attach sheet music</MediaPicker>
                    {/if}
                {/if}
            </div>
            {#if editing}
                <p class="hint">[Verse] starts a section. Write chords on the line above the words, or inside them as [G].</p>
                <textarea aria-label="Lyrics and chords" spellcheck="false" bind:value={editing.lyrics} />
            {:else}
                <!-- leadSheetHtml escapes all song text -->
                <div class="paper">
                    {@html css + leadSheetHtml(sheet)}
                    {#if sheetPath}
                        {#key id}<SheetMusic path={sheetPath} transpose={effectiveSheetTranspose(show?.sheetMusic, transpose)} bind:svg={staff} />{/key}
                    {/if}
                </div>
            {/if}
        {:else}
            <p>No songs yet.</p>
        {/if}
    </section>
</div>

<style>
    .book {
        display: grid;
        grid-template-columns: 240px 6px minmax(0, 1fr);
        gap: 6px;
        width: 1000px;
        max-width: 100%;
        height: 68vh;
        font-size: 13px;
    }
    aside,
    section {
        display: flex;
        flex-direction: column;
        gap: 8px;
        min-height: 0;
    }
    ul {
        flex: 1;
        overflow: auto;
        margin: 0;
        padding: 0;
        list-style: none;
    }
    li button {
        width: 100%;
        text-align: start;
        border: 0;
        background: none;
    }
    li button.active {
        background: var(--secondary);
        color: var(--secondary-text);
    }
    .tools {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
    }
    .paper {
        flex: 1;
        overflow: auto;
        background: #fff;
        border-radius: 6px;
    }
    textarea {
        flex: 1;
        font: 14px/1.4 monospace;
        padding: 10px;
        resize: none;
        white-space: pre;
    }
    input,
    select,
    textarea {
        background: var(--primary-darker);
        color: var(--text);
        border: 1px solid var(--line);
        border-radius: 4px;
    }
    input[type="search"],
    select {
        padding: 5px 8px;
    }
    button {
        padding: 5px 10px;
        border: 1px solid var(--line);
        border-radius: 4px;
        background: var(--primary-lighter);
        color: var(--text);
        cursor: pointer;
    }
    button.primary {
        background: var(--secondary);
        color: var(--secondary-text);
        font-weight: bold;
    }
    button:disabled {
        opacity: 0.5;
    }
    .import {
        display: flex;
        flex-direction: column;
        gap: 4px;
    }
    .hint {
        margin: 0;
        opacity: 0.7;
    }
</style>
