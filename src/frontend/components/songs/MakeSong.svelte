<script lang="ts">
    import { onDestroy } from "svelte"
    import { Main } from "../../../types/IPC/Main"
    import { setTempShows } from "../../converters/importHelpers"
    import { requestMain, sendMain } from "../../IPC/main"
    import { activePopup, activeEdit, activePage, activeProject, activeShow, categories, projects, shows, special, templates, textCache } from "../../stores"
    import { openAiConnectSafely } from "../../ai/llm/llmManager"
    import { approveDraft } from "../../utils/aiSong"
    import { newToast } from "../../utils/common"
    import { songList } from "../../utils/songs"
    import { buildShowFromStructuredLyrics, classifyPasteInput, cleanPastedLyrics, detectRepeatedSections, findSameTitleSongs, inferSongTitle } from "../../utils/ytSongLyrics"
    import { inlineChords, isChordLine } from "../../show/chordSheet"
    import { withSongFont } from "../../show/songFont"
    import { announceSaved, applySongFont, applySongLook, saveSongEdit, setSongAudio } from "./lineUp"
    import MediaPicker from "../inputs/MediaPicker.svelte"
    import SongAudio from "./SongAudio.svelte"
    import SongPreview from "./SongPreview.svelte"
    import { applySongTheme, previewSlides } from "./songTheme"
    import SongFontPicker from "./SongFontPicker.svelte"
    import type { LyricSearchResult } from "../../../types/Main"
    import { filterBadArtists, hasBadWords } from "../../utils/lyricFilter"
    import { SONG_SITES } from "../../../types/SongSites"
    import { makeSong, makingSong, resetMakeSong, searchWeb, songSnapshot } from "./songsView"

    // a section tag starts a section even without a blank line before it
    $: lyrics = inlineChords($makeSong.lyrics).replace(/\n+(?=[ \t]*\[[^\]\n]*\][ \t]*(\n|$))/g, "\n\n")
    $: structured = lyrics.trim() ? detectRepeatedSections(lyrics) : { sections: [], layoutOrder: [] }
    $: editing = !!$makeSong.editId
    $: existingVersions = !editing && $makeSong.title.trim() ? findSameTitleSongs($makeSong.title, $shows, $textCache) : []
    $: draftFirstLine =
        $makeSong.lyrics
            .split("\n")
            .map((l) => l.trim())
            .find((l) => l && !/^\[.+\]$/.test(l)) || ""

    // theme for this song; starts on the operator's default
    let theme: string = $special.songTemplate || ""
    function makeDefault(e: Event) {
        const checked = (e.target as HTMLInputElement).checked
        special.update((a) => ({ ...a, songTemplate: checked ? theme : "" }))
    }

    // only a new song starts on the default look
    $: font = $makeSong.font === undefined ? (editing ? null : $special.songFont || null) : $makeSong.font
    $: typed = structured.sections.length ? buildShowFromStructuredLyrics({ title: "Preview", lyrics, category: "song", categories: $categories, linesPerSlide: $makeSong.linesPerSlide }).show : null
    $: styled = typed && font ? withSongFont(typed, font) : typed
    $: typedSlides = styled ? previewSlides(styled) : []
    $: hasLineUp = !!$projects[$activeProject || ""]

    // Edit-mode Paste lyrics keeps original verbatim behavior (no cleanup, no YouTube fetch)
    async function pasteLyrics() {
        const text = await navigator.clipboard.readText().catch(() => "")
        if (!text.trim()) return newToast("The clipboard is empty. Copy the lyrics first.")
        $makeSong.lyrics = text.replace(/\r\n?/g, "\n").trim()
    }

    // One unified input for New song: YouTube link OR pasted lyrics text -> auto-cleaned, auto-titled, auto-split into 2-line slides
    let pasteBox = ""
    let pasteBusy = false
    let pasteError = ""
    let pasteRunId = 0
    let busyText = ""
    let results: LyricSearchResult[] = []
    let picked: { song: LyricSearchResult; lyrics: string } | null = null

    onDestroy(() => {
        pasteRunId++
    })

    function cancelQuickPaste() {
        pasteRunId++
        pasteBusy = false
    }

    async function pasteQuickClipboard() {
        const text = await navigator.clipboard.readText().catch(() => "")
        if (!text.trim()) return newToast("The clipboard is empty. Copy a YouTube link or lyrics first.")
        await applyQuickInput(text)
    }

    function handleQuickPaste(e: ClipboardEvent) {
        const pasted = e.clipboardData?.getData("text") || ""
        if (!pasted.trim()) return
        // one plain line is a title to search: let it land in the box
        if (classifyPasteInput(pasted).kind === "text" && !pasted.trim().includes("\n")) return
        e.preventDefault()
        pasteBox = pasted.includes("\n") ? "" : pasted.trim()
        void applyQuickInput(pasted)
    }

    function setAutoMeta(nextTitle: string, nextArtist: string) {
        if (!$makeSong.title.trim() || $makeSong.title === $makeSong.autoTitle) {
            $makeSong.title = nextTitle
            $makeSong.autoTitle = nextTitle
        }
        if (!$makeSong.artist.trim() || $makeSong.artist === $makeSong.autoArtist) {
            $makeSong.artist = nextArtist
            $makeSong.autoArtist = nextArtist
        }
    }

    async function applyQuickInput(raw: string) {
        const kind = classifyPasteInput(raw)
        pasteError = ""
        results = []
        picked = null
        if (kind.kind === "empty") return
        if (kind.kind === "other-url") {
            pasteError = "Paste a YouTube link."
            return
        }
        if (kind.kind === "text") {
            if (!kind.text.includes("\n")) {
                await searchLyrics(kind.text)
                return
            }
            const cleaned = cleanPastedLyrics(kind.text, { linesPerSlide: $makeSong.linesPerSlide })
            if (!cleaned) {
                pasteError = "No lyrics found in the pasted text."
                return
            }
            $makeSong.lyrics = cleaned
            setAutoMeta(inferSongTitle(cleaned), "")
            pasteBox = ""
            newToast("Song ready — review and click Save.")
            return
        }

        // YouTube URL -> existing extractYouTubeLyrics IPC (do not overwrite lyrics typed while waiting)
        const runId = ++pasteRunId
        const lyricsBefore = $makeSong.lyrics
        busyText = "Getting lyrics from YouTube..."
        pasteBusy = true
        const res = await requestMain(Main.YT_EXTRACT_LYRICS, { url: kind.url }).catch(() => null)
        if (runId !== pasteRunId) return
        pasteBusy = false
        if ($makeSong.lyrics !== lyricsBefore) {
            pasteError = "Kept the lyrics you typed while YouTube was loading."
            return
        }
        if (!res?.ok || !res.lyrics) {
            pasteError = res?.error || "Could not get lyrics from that YouTube video. Paste the lyrics directly instead."
            return
        }
        const cleaned = cleanPastedLyrics(res.lyrics, { dedupe: res.source === "captions", linesPerSlide: $makeSong.linesPerSlide })
        $makeSong.lyrics = cleaned
        const ytTitle = (res.title || "").replace(/\s*[\[(](?:with\s+)?lyrics[\])]\s*$/i, "").trim()
        setAutoMeta(ytTitle || inferSongTitle(cleaned), res.channel || "")
        pasteBox = ""
        newToast("Song ready — review and click Save.")
    }

    // "Title" or "Title - Artist"
    async function searchLyrics(query: string) {
        const [title, ...artist] = query.split(" - ")
        const runId = ++pasteRunId
        busyText = "Searching for lyrics..."
        pasteBusy = true
        const found = await requestMain(Main.SEARCH_LYRICS, { title: title.trim(), artist: artist.join(" - ").trim() }, undefined, 40000)
        if (runId !== pasteRunId) return
        pasteBusy = false
        // results with chords first
        results = filterBadArtists(found || []).sort((a, b) => Number(hasChordSheet(b)) - Number(hasChordSheet(a)))
        if (!found) pasteError = "Lyric search failed. Check your internet connection and try again."
        else if (!results.length) pasteError = "No songs found. Try another title, or paste the lyrics."
    }

    // only Ultimate Guitar serves chords; chords are never made up for the others
    const hasChordSheet = (song: LyricSearchResult) => song.source === "Ultimate Guitar"
    $: chordLines = $makeSong.lyrics.split("\n").some(isChordLine)

    async function pickResult(song: LyricSearchResult) {
        const runId = ++pasteRunId
        pasteError = ""
        picked = null
        busyText = "Getting the lyrics..."
        pasteBusy = true
        const res = await requestMain(Main.GET_LYRICS, { song }, undefined, 40000)
        if (runId !== pasteRunId) return
        pasteBusy = false
        const found = res?.lyrics && !hasBadWords(res.lyrics) ? cleanPastedLyrics(res.lyrics, { linesPerSlide: $makeSong.linesPerSlide }) : ""
        if (!found) pasteError = `Could not get lyrics from ${song.source}. Pick another result.`
        else if ($makeSong.lyrics.trim()) picked = { song, lyrics: found }
        else useLyrics(song, found)
    }

    function useLyrics(song: LyricSearchResult, found: string) {
        $makeSong.lyrics = found
        $makeSong.title = $makeSong.autoTitle = song.title
        $makeSong.artist = $makeSong.autoArtist = song.artist
        results = []
        picked = null
        pasteBox = ""
        newToast(found.split("\n").some(isChordLine) ? "Song ready with chords — review and click Save." : "Song ready, lyrics only: this result has no chords.")
    }

    function saveEdit() {
        const id = $makeSong.editId
        saveSongEdit($makeSong, lyrics)
        done(id)
        newToast("Song saved.")
    }

    function save(createLineUp = false) {
        if (editing) return saveEdit()
        saveStructured(existingVersions.length > 0, createLineUp)
    }

    // a saved song's blank lines mostly come from the old split: join them inside each section, as Save does
    function rejoinSections() {
        $makeSong.linesChanged = true
        if (editing) $makeSong.lyrics = $makeSong.lyrics.replace(/\n{2,}(?![ \t]*\[)/g, "\n")
    }

    // a new song's draft stays for next time; changes to a saved song would be lost, so ask first
    let discard: (() => void) | null = null
    function close() {
        discard = null
        makingSong.set(false)
        if (editing) resetMakeSong()
    }
    function cancel(then = close) {
        if (editing && songSnapshot($makeSong) !== $makeSong.snapshot) discard = then
        else then()
    }

    function escape(e: KeyboardEvent) {
        // a popup on top keeps its own Escape, and Escape must not also clear the screen
        if (e.key !== "Escape" || $activePopup) return
        e.preventDefault()
        e.stopImmediatePropagation()
        // an open font list closes first
        const menu = (e.target as Element)?.closest?.("details[open]")
        if (menu) return menu.removeAttribute("open")
        if (discard) discard = null
        else cancel()
    }

    function openSlideEditor() {
        const id = $makeSong.editId
        cancel(() => {
            close()
            activeEdit.set({ type: "show", slide: 0, items: [], showId: id })
            activePage.set("edit")
        })
    }

    function insertTag(tag: string) {
        const before = $makeSong.lyrics.trimEnd()
        $makeSong.lyrics = `${before}${before ? "\n\n" : ""}[${tag}]\n`
    }
    const setLook = (next: object) => ($makeSong.look = { ...$makeSong.look, ...next })

    function saveStructured(asNewVersion = false, createLineUp = false) {
        if (!$makeSong.lyrics.trim()) return
        const baseTitle = $makeSong.title.trim() || "Untitled Song"
        const artist = $makeSong.artist.trim()
        const finalTitle = asNewVersion && artist ? `${baseTitle} (${artist})` : baseTitle
        const built = buildShowFromStructuredLyrics({
            title: finalTitle,
            artist,
            lyrics,
            category: "song",
            categories: $categories,
            linesPerSlide: $makeSong.linesPerSlide
        })
        built.show.meta = { ...built.show.meta, CCLI: $makeSong.ccli.trim(), key: $makeSong.key.trim() }
        setTempShows([built], { suppressFinishedToast: true })
        applySongTheme(built.id, theme)
        applySongFont(built.id, font)
        applySongLook(built.id, $makeSong.look)
        if ($makeSong.audio) setSongAudio(built.id, $makeSong.audio)
        done(built.id)
        announceSaved(built.id, createLineUp)
    }

    // the site opens in its own window; "Use selection" there fills this form
    function searchSite(e: Event) {
        const select = e.currentTarget as HTMLSelectElement
        const query = [$makeSong.title, $makeSong.artist]
            .map((a) => a.trim())
            .filter(Boolean)
            .join(" ")
        sendMain(Main.SONG_SEARCH, { site: select.value, query })
        select.value = ""
    }

    let connected: boolean | null = null
    async function checkConnection() {
        connected = !!(await requestMain(Main.AI_KEY_STATUS))?.anthropic
    }
    // again whenever a popup closes: the key may have just been pasted
    $: if (!$activePopup) checkConnection()

    // the library first, the web only when the song is not there
    function search() {
        const query = $makeSong.query.trim()
        if (!query) return
        const matches = songList($shows, $categories, "all", query)
        $makeSong = { ...$makeSong, draft: null, error: "", matches }
        if (!matches.length) searchWeb()
    }

    $: draft = $makeSong.draft
    $: preview = draft ? previewSlides(draft.show as any) : []

    function approve() {
        if (!draft) return
        const made = approveDraft(draft) as { id: string }
        applySongTheme(made.id, theme)
        applySongFont(made.id, $special.songFont)
        done(made.id)
        announceSaved(made.id)
    }

    function done(id: string) {
        activeShow.set({ id, type: "show" })
        makingSong.set(false)
        resetMakeSong()
    }
</script>

<svelte:window on:keydown|capture={escape} />

<div class="backdrop" role="presentation">
    <section role="dialog" aria-label={editing ? "Edit song" : "New song"} data-testid="make-song-panel">
        <header>
            <b>{editing ? "Edit song" : "New song"}</b>
            {#if !editing}
                <div class="tabs">
                    <button type="button" class:active={$makeSong.tab === "create"} on:click={() => ($makeSong.tab = "create")}>Write or paste</button>
                    <button type="button" class:active={$makeSong.tab === "ai"} on:click={() => ($makeSong.tab = "ai")}>Use AI</button>
                </div>
            {:else}
                <button type="button" on:click={openSlideEditor}>Slide editor</button>
            {/if}
            <div class="actions" data-testid="song-actions">
                {#if discard}
                    <span class="ask-discard" role="alert">Discard your changes?</span>
                    <button type="button" on:click={() => (discard = null)}>Keep editing</button>
                    <button type="button" on:click={() => discard?.()}>Discard</button>
                {:else}
                    <button type="button" on:click={() => cancel()}>Cancel</button>
                {/if}
                {#if editing}
                    <button type="button" class="primary" disabled={!$makeSong.lyrics.trim()} on:click={() => save()}>Save</button>
                {:else if $makeSong.tab === "create"}
                    {#if hasLineUp}
                        <button type="button" class="primary" disabled={!$makeSong.lyrics.trim()} on:click={() => save()}>{existingVersions.length ? "Save as another version and add" : "Save and add to line-up"}</button>
                    {:else}
                        <button type="button" disabled={!$makeSong.lyrics.trim()} on:click={() => save()}>Save only</button>
                        <button type="button" class="primary" disabled={!$makeSong.lyrics.trim()} on:click={() => save(true)}>Create line-up and add</button>
                    {/if}
                {/if}
            </div>
        </header>

        {#if editing || $makeSong.tab === "create"}
            <div class="columns">
                <div class="left">
                    <div class="tabs">
                        <button type="button" class:active={$makeSong.panel === "lyrics"} on:click={() => ($makeSong.panel = "lyrics")}>Lyrics</button>
                        <button type="button" class:active={$makeSong.panel === "style"} on:click={() => ($makeSong.panel = "style")}>Style</button>
                        <button type="button" class:active={$makeSong.panel === "transition"} on:click={() => ($makeSong.panel = "transition")}>Transition</button>
                    </div>

                    {#if $makeSong.panel === "lyrics"}
                        {#if !editing}
                            <div class="quick-paste">
                                <div class="quick-paste-row">
                                    <input
                                        class="edit"
                                        data-testid="quick-paste-input"
                                        aria-label="Song title, YouTube link or lyrics"
                                        placeholder="Song title, YouTube link or lyrics..."
                                        bind:value={pasteBox}
                                        on:paste={handleQuickPaste}
                                        on:input={() => {
                                            if (!pasteBox.trim()) pasteError = ""
                                        }}
                                        on:keydown={(e) => {
                                            if (e.key === "Enter") {
                                                e.preventDefault()
                                                void applyQuickInput(pasteBox)
                                            }
                                        }}
                                        disabled={pasteBusy}
                                    />
                                    {#if pasteBusy}
                                        <button type="button" data-testid="quick-paste-cancel" on:click={cancelQuickPaste}>Cancel</button>
                                    {:else if pasteBox.trim()}
                                        <button type="button" class="primary" data-testid="paste-lyrics" on:click={() => applyQuickInput(pasteBox)}>{classifyPasteInput(pasteBox).kind === "text" && !pasteBox.trim().includes("\n") ? "Search" : "Get song"}</button>
                                    {:else}
                                        <button type="button" class="primary" data-testid="paste-lyrics" on:click={pasteQuickClipboard}>Paste</button>
                                    {/if}
                                </div>
                                {#if pasteBusy}
                                    <p class="dim" role="status" data-testid="quick-paste-status">{busyText}</p>
                                {:else if pasteError}
                                    <p class="error" role="alert" data-testid="quick-paste-error">{pasteError}</p>
                                {/if}
                                {#if picked}
                                    <div class="matches" role="alert" data-testid="lyric-replace">
                                        <span class="dim">Replace the lyrics you typed with "{picked.song.title}"?</span>
                                        <button type="button" on:click={() => picked && useLyrics(picked.song, picked.lyrics)}>Replace</button>
                                        <button type="button" on:click={() => (picked = null)}>Keep mine</button>
                                    </div>
                                {/if}
                                {#if results.length}
                                    <div class="results" data-testid="lyric-results">
                                        {#each results as song}
                                            <button type="button" disabled={pasteBusy} on:click={() => pickResult(song)}><b>{song.title}</b> <span class="dim">{song.artist} · {song.source} · {hasChordSheet(song) ? "Chords" : "No chords"}</span></button>
                                        {/each}
                                    </div>
                                {/if}
                            </div>
                        {/if}
                        <div class="row-2">
                            <label>Title<input class="edit" placeholder="Song title" aria-label="Song title" bind:value={$makeSong.title} /></label>
                            <label>Author<input class="edit" placeholder="Artist or writer" aria-label="Artist" bind:value={$makeSong.artist} /></label>
                        </div>
                        <div class="row-3">
                            <label>CCLI<input class="edit" aria-label="CCLI number" bind:value={$makeSong.ccli} /></label>
                            <label>Key<input class="edit" aria-label="Song key" bind:value={$makeSong.key} /></label>
                            <label
                                >Lines per slide
                                <select class="edit" aria-label="Lines per slide" bind:value={$makeSong.linesPerSlide} on:change={rejoinSections}>
                                    {#each [1, 2, 3, 4, 5, 6] as lines}
                                        <option value={lines}>{lines}</option>
                                    {/each}
                                </select>
                            </label>
                        </div>
                        <div class="matches">
                            {#if editing}
                                <button type="button" class="primary" data-testid="paste-lyrics" on:click={pasteLyrics}>Paste lyrics</button>
                            {/if}
                            <select class="edit search-site" aria-label="Search a song site" on:change={searchSite}>
                                <option value="">Search...</option>
                                {#each SONG_SITES as site}
                                    <option value={site.id}>{site.name}</option>
                                {/each}
                            </select>
                            <button type="button" on:click={() => insertTag("Verse")}>+ Verse</button>
                            <button type="button" on:click={() => insertTag("Chorus")}>+ Chorus</button>
                            <button type="button" on:click={() => insertTag("Bridge")}>+ Bridge</button>
                        </div>
                        <SongAudio editable audio={$makeSong.audio} on:change={(e) => ($makeSong.audio = e.detail)} />
                        <p class="dim">Put section names in brackets, like [Chorus]. A blank line starts a new slide.</p>
                        <textarea class="edit lyrics" class:chord-lines={chordLines} placeholder="[Verse]" aria-label="Lyrics" bind:value={$makeSong.lyrics} />
                        {#if existingVersions.length > 0 && $makeSong.lyrics.trim()}
                            <div class="compare-box" data-testid="same-title-compare">
                                <div class="compare-head">
                                    <strong>A song with this title already exists in your library.</strong>
                                    <span class="dim">Compare side by side — existing songs are never overwritten.</span>
                                </div>
                                <div class="compare-grid">
                                    <div class="compare-col">
                                        <div class="compare-lbl">Existing in library</div>
                                        {#each existingVersions as ex (ex.id)}
                                            <div class="compare-item">
                                                <b>{ex.name}</b>
                                                <span class="dim">{ex.author || "Unknown artist"}</span>
                                                <span class="first-line">{ex.firstLine || "(no lyric preview)"}</span>
                                            </div>
                                        {/each}
                                    </div>
                                    <div class="compare-col">
                                        <div class="compare-lbl">New draft</div>
                                        <div class="compare-item">
                                            <b>{$makeSong.title.trim()}{$makeSong.artist.trim() ? ` (${$makeSong.artist.trim()})` : ""}</b>
                                            <span class="dim">{$makeSong.artist.trim() || "Add artist above to label version"}</span>
                                            <span class="first-line">{draftFirstLine}</span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        {/if}
                    {:else if $makeSong.panel === "style"}
                        <SongFontPicker full {font} show={styled} on:change={(e) => ($makeSong.font = e.detail)} />
                        <div class="theme">
                            <label>Background color <input type="color" aria-label="Background color" value={$makeSong.look.background || "#000000"} on:change={(e) => setLook({ background: e.currentTarget.value })} /></label>
                            <MediaPicker id="song-background" title="Choose a background picture or video" filter={{ name: "Picture or video", extensions: ["jpg", "jpeg", "png", "webp", "mp4", "webm", "mov"] }} on:picked={(e) => setLook({ media: { path: e.detail, name: e.detail.split(/[\\/]/).pop() } })}>
                                {$makeSong.look.media?.name || "Choose picture or video"}
                            </MediaPicker>
                        </div>
                        {#if !editing}
                            <div class="theme">
                                <label>
                                    Theme
                                    <select class="edit" aria-label="Song theme" bind:value={theme}>
                                        <option value="">My Worship song (built in)</option>
                                        {#each Object.entries($templates) as [templateId, t]}
                                            <option value={templateId}>{t.name}</option>
                                        {/each}
                                    </select>
                                </label>
                                <label><input type="checkbox" checked={!!theme && $special.songTemplate === theme} disabled={!theme} on:change={makeDefault} /> Use for new songs</label>
                            </div>
                        {/if}
                    {:else}
                        <label>
                            Transition between slides
                            <select class="edit" aria-label="Transition" value={$makeSong.look.transition || ""} on:change={(e) => setLook({ transition: e.currentTarget.value })}>
                                <option value="">{editing ? "Keep as it is" : "Screen default"}</option>
                                <option value="none">Instant</option>
                                <option value="500">Fade (0.5 s)</option>
                                <option value="1000">Slow fade (1 s)</option>
                            </select>
                        </label>
                    {/if}
                </div>
                <div class="right">
                    <SongPreview slides={typedSlides} background={$makeSong.look.background} size={font?.size || 100} family={font?.family || ""} lineHeight={font?.lineHeight || 1.2} />
                </div>
            </div>
        {:else if connected === false}
            <div class="help">
                <p><b>No AI is connected.</b></p>
                <p>Paste an API key: Use AI needs an Anthropic key. Searches are billed to your Anthropic account.</p>
                <button type="button" class="primary" on:click={() => openAiConnectSafely()}>Paste an API key</button>
            </div>
        {:else}
            <form class="ask" on:submit|preventDefault={search}>
                <input class="edit" placeholder="Song title (and singer)" aria-label="Song to find" bind:value={$makeSong.query} />
                <button type="submit" class="primary" disabled={$makeSong.searching || !$makeSong.query.trim()}>Find song</button>
            </form>

            {#if $makeSong.searching}
                <p class="dim" role="status">Claude is searching the web. Nothing is saved yet.</p>
            {:else if $makeSong.matches.length}
                <p>Already in your library:</p>
                <div class="matches">
                    {#each $makeSong.matches.slice(0, 8) as match}
                        <button type="button" on:click={() => done(match.id)}>{match.name}</button>
                    {/each}
                    <button type="button" on:click={searchWeb}>Search the web anyway</button>
                </div>
            {:else if $makeSong.error}
                <p class="error" role="alert">{$makeSong.error}</p>
                <p class="dim">Try searching a song site or paste the lyrics directly:</p>
                <div class="matches" data-testid="ai-song-fallback">
                    {#each SONG_SITES as site}
                        <button type="button" on:click={() => sendMain(Main.SONG_SEARCH, { site: site.id, query: $makeSong.query.trim() })}>{site.name}</button>
                    {/each}
                    <button
                        type="button"
                        class="primary"
                        on:click={() => {
                            $makeSong = { ...$makeSong, tab: "create", title: $makeSong.title || $makeSong.query.trim(), error: "" }
                        }}>Paste lyrics</button
                    >
                </div>
            {:else if draft}
                <p><b>{draft.name}</b> · Source: <a href={draft.source} on:click|preventDefault={() => sendMain(Main.URL, draft?.source || "")}>{draft.source}</a></p>
                <div class="slides">
                    {#each preview as slide, i}
                        <div class="slide">
                            <div class="lines">
                                {#each slide.items?.[0]?.lines || [] as line}
                                    <div>{line.text?.map((t) => t.value).join("")}</div>
                                {/each}
                            </div>
                            <small>{i + 1}{slide.group ? ` · ${slide.group}` : ""}</small>
                        </div>
                    {/each}
                </div>
                <div class="matches foot">
                    <button type="button" class="primary" on:click={approve}>Approve and save</button>
                    <button type="button" on:click={() => ($makeSong.draft = null)}>Discard</button>
                    <span class="dim">Check the words against the source before you approve.</span>
                </div>
            {/if}
        {/if}
    </section>
</div>

<style>
    .backdrop {
        position: fixed;
        inset: 0;
        z-index: 1000; /* above the dock and chat, below popups */
        display: flex;
        padding: 3vh 3vw;
        background: rgb(0 0 0 / 65%);
    }
    section {
        display: flex;
        flex-direction: column;
        flex: 1;
        gap: 10px;
        padding: 12px 14px;
        overflow-y: auto;
        border: 1px solid var(--secondary);
        border-radius: 10px;
        background: var(--primary);
    }
    header,
    .tabs,
    .matches,
    .ask {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
    }
    .tabs {
        margin-left: auto;
    }
    .ask-discard {
        align-self: center;
        color: #ffd43b;
        font-weight: bold;
    }
    .actions {
        display: flex;
        gap: 8px;
        margin-left: auto;
    }
    .columns {
        display: flex;
        gap: 16px;
        flex: 1;
        min-height: 0;
    }
    .left,
    .right {
        display: flex;
        flex-direction: column;
        flex: 1;
        gap: 8px;
        min-width: 0;
        overflow-y: auto;
    }
    label {
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 12px;
    }
    .theme label {
        flex-direction: row;
        align-items: center;
        gap: 6px;
    }
    .theme {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 12px;
    }
    .lyrics {
        flex: 1;
        min-height: 160px;
        resize: none;
    }
    .row-3 {
        display: grid;
        grid-template-columns: 1fr 1fr 1fr;
        gap: 8px;
    }
    .row-2 {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
    }
    .quick-paste {
        display: flex;
        flex-direction: column;
        gap: 4px;
    }
    .quick-paste-row {
        display: flex;
        gap: 8px;
        align-items: center;
    }
    .quick-paste-row input {
        flex: 1;
        min-width: 0;
    }
    .ask input {
        flex: 1;
    }
    input,
    textarea {
        padding: 8px 10px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-darker);
        color: var(--text);
        font: inherit;
    }
    button {
        padding: 6px 12px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-lighter);
        color: var(--text);
        font: inherit;
        font-size: 12px;
        font-weight: bold;
        cursor: pointer;
    }
    button.active {
        border-color: var(--secondary);
        background: var(--secondary-opacity);
    }
    .primary {
        background: var(--secondary);
        border-color: var(--secondary);
        color: var(--textInvert);
    }
    button:disabled {
        opacity: 0.45;
        cursor: default;
    }
    .dim {
        color: var(--text-muted);
        font-size: 12px;
        margin: 0;
    }
    /* chords are placed by column, so every letter needs the same width and lines must not wrap */
    textarea.lyrics.chord-lines {
        font-family: monospace;
        white-space: pre;
    }
    .results {
        display: flex;
        flex-direction: column;
        gap: 2px;
        max-height: 180px;
        overflow-y: auto;
        flex-shrink: 0;
    }
    .results button {
        text-align: start;
        flex-shrink: 0;
    }
    .error {
        white-space: normal;
        overflow-wrap: anywhere;
        color: #ff8787;
        font-size: 12px;
        margin: 0;
    }
</style>
