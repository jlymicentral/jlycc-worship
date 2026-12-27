<script lang="ts">
    import { onMount } from "svelte"
    import { Main } from "../../../types/IPC/Main"
    import { setTempShows } from "../../converters/importHelpers"
    import { requestMain, sendMain } from "../../IPC/main"
    import { activeShow, categories, shows, textCache } from "../../stores"
    import { connectAiCli } from "../../utils/aiCli"
    import { approveDraft } from "../../utils/aiSong"
    import { songList } from "../../utils/songs"
    import { buildShowFromStructuredLyrics, detectRepeatedSections, findSameTitleSongs } from "../../utils/ytSongLyrics"
    import { makeSong, makingSong, resetMakeSong, searchWeb, type YtSearchItem } from "./songsView"

    const YT_LINK_RE = /(?:youtube\.com\/(?:watch\?.*?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i

    $: structured = $makeSong.lyrics.trim() ? detectRepeatedSections($makeSong.lyrics) : { sections: [], layoutOrder: [] }
    $: existingVersions = $makeSong.title.trim() ? findSameTitleSongs($makeSong.title, $shows, $textCache) : []
    $: isYtLink = YT_LINK_RE.test($makeSong.ytQuery.trim())
    $: draftFirstLine = $makeSong.lyrics
        .split("\n")
        .map((l) => l.trim())
        .find((l) => l && !/^\[.+\]$/.test(l)) || ""

    function saveStructured(asNewVersion = false) {
        if (!$makeSong.lyrics.trim()) return
        const baseTitle = $makeSong.title.trim() || "Untitled Song"
        const artist = $makeSong.artist.trim()
        const finalTitle = asNewVersion && artist ? `${baseTitle} (${artist})` : baseTitle
        const built = buildShowFromStructuredLyrics({
            title: finalTitle,
            artist,
            lyrics: $makeSong.lyrics,
            category: "song",
            categories: $categories,
            sourceUrl: $makeSong.sourceUrl || undefined
        })
        setTempShows([built])
        done(built.id)
    }

    async function runYouTubeSearch() {
        const q = $makeSong.ytQuery.trim()
        if (!q || $makeSong.ytSearching) return
        if (YT_LINK_RE.test(q)) {
            await extractFromYouTube(q)
            return
        }
        $makeSong = { ...$makeSong, ytSearching: true, ytError: "", ytResults: [] }
        const res = await requestMain(Main.YT_SEARCH_SONGS, { query: q }, undefined, 20000)
        if (!res?.ok || !res.results?.length) {
            $makeSong = { ...$makeSong, ytSearching: false, ytError: res?.error || "No YouTube videos found." }
            return
        }
        $makeSong = { ...$makeSong, ytSearching: false, ytResults: res.results, ytError: "" }
    }

    async function extractFromYouTube(url: string, item?: YtSearchItem) {
        if ($makeSong.ytExtracting) return
        $makeSong = { ...$makeSong, ytExtracting: true, ytError: "" }
        const res = await requestMain(Main.YT_EXTRACT_LYRICS, { url }, undefined, 55000)
        if (!res?.ok || !res.lyrics) {
            $makeSong = { ...$makeSong, ytExtracting: false, ytError: res?.error || "Could not extract lyrics from YouTube." }
            return
        }
        // M3: Picking a new video always updates title & artist to the picked video so Save as another version carries the right metadata
        $makeSong = {
            ...$makeSong,
            ytExtracting: false,
            ytError: "",
            title: res.title || item?.title || $makeSong.title.trim() || "",
            artist: res.channel || item?.channel || "",
            lyrics: res.lyrics,
            sourceUrl: url,
            sourceKind: res.source || ""
        }
    }

    let connected: boolean | null = null
    let found = false
    async function checkConnection() {
        const status = await requestMain(Main.AI_CLI_STATUS)
        found = !!status?.found
        connected = found && status?.answer === "connected"
    }
    onMount(checkConnection)

    async function connect() {
        await connectAiCli()
        await checkConnection()
    }

    // the library first, the web only when the song is not there
    function search() {
        const query = $makeSong.query.trim()
        if (!query) return
        const matches = songList($shows, $categories, "all", query)
        $makeSong = { ...$makeSong, draft: null, error: "", matches }
        if (!matches.length) searchWeb()
    }

    $: draft = $makeSong.draft
    $: preview = draft ? (Object.values(draft.show.layouts)[0]?.slides || []).flatMap((a) => [a.id, ...(draft!.show.slides[a.id]?.children || [])]).map((id) => draft!.show.slides[id]) : []

    function approve() {
        if (!draft) return
        const made = approveDraft(draft) as { id: string }
        done(made.id)
    }

    function done(id: string) {
        activeShow.set({ id, type: "show" })
        makingSong.set(false)
        resetMakeSong()
    }
</script>

<section aria-label="New song" data-testid="make-song-panel">
    <header>
        <b>New song</b>
        <span class="dim">2 lines per slide · repeat sections reused</span>
        <div class="tabs">
            <button type="button" class:active={$makeSong.tab === "create"} on:click={() => ($makeSong.tab = "create")}>Paste lyrics</button>
            <button type="button" class:active={$makeSong.tab === "youtube"} on:click={() => ($makeSong.tab = "youtube")}>YouTube</button>
            <button type="button" class:active={$makeSong.tab === "ai"} on:click={() => ($makeSong.tab = "ai")}>Use AI</button>
            <button type="button" aria-label="Close" on:click={() => makingSong.set(false)}>×</button>
        </div>
    </header>

    {#if $makeSong.tab === "create" || $makeSong.tab === "youtube"}
        {#if $makeSong.tab === "youtube"}
            <form class="ask" on:submit|preventDefault={runYouTubeSearch}>
                <input
                    class="edit"
                    placeholder="Paste YouTube link or type song title / lyric line..."
                    aria-label="YouTube link or search query"
                    bind:value={$makeSong.ytQuery}
                />
                <button type="submit" class="primary" disabled={$makeSong.ytSearching || $makeSong.ytExtracting || !$makeSong.ytQuery.trim()}>
                    {#if $makeSong.ytSearching}Searching…{:else if $makeSong.ytExtracting}Extracting…{:else if isYtLink}Get Lyrics{:else}Search YouTube{/if}
                </button>
            </form>
            <p class="dim">YouTube is a reference only — pick a version to draft lyrics, compare, and edit before saving. Never auto-imports.</p>

            {#if $makeSong.ytError}
                <p class="error" role="alert">{$makeSong.ytError}</p>
            {/if}

            {#if $makeSong.ytResults.length}
                <div class="yt-results" data-testid="yt-search-results">
                    {#each $makeSong.ytResults as item (item.videoId)}
                        <div class="yt-card">
                            <img src={item.thumbnail} alt={item.title} />
                            <div class="yt-meta">
                                <strong class="yt-title">{item.title}</strong>
                                <span class="dim">{item.channel} · {item.duration}</span>
                            </div>
                            <div class="yt-actions">
                                <button type="button" on:click={() => sendMain(Main.URL, item.url)}>Open video</button>
                                <button type="button" class="primary" disabled={$makeSong.ytExtracting} on:click={() => extractFromYouTube(item.url, item)}>Use as reference</button>
                            </div>
                        </div>
                    {/each}
                </div>
            {/if}
        {/if}

        <form on:submit|preventDefault={() => saveStructured(existingVersions.length > 0)}>
            <div class="row-2">
                <input class="edit" placeholder="Song title" aria-label="Song title" bind:value={$makeSong.title} />
                <input class="edit" placeholder="Artist / Channel (for version label)" aria-label="Artist" bind:value={$makeSong.artist} />
            </div>
            <textarea
                class="edit"
                rows="6"
                placeholder="Paste or edit lyrics here. Blank lines separate stanzas; repeated stanzas automatically become one shared Chorus/Bridge."
                aria-label="Lyrics"
                bind:value={$makeSong.lyrics}
            />

            {#if structured.sections.length}
                <div class="sections-bar">
                    <span>
                        Sections ({structured.layoutOrder.length} in layout):
                        {structured.sections.map((s) => (s.count > 1 ? `${s.label} (×${s.count})` : s.label)).join(", ")}
                    </span>
                    {#if $makeSong.sourceKind}<span class="dim">Draft from {$makeSong.sourceKind === "captions" ? "YouTube captions" : "Gemini transcription"}</span>{/if}
                </div>
            {/if}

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
                    <div class="matches">
                        <button type="button" on:click={() => done(existingVersions[0].id)}>Keep existing</button>
                        <button type="submit" class="primary">
                            Save as another version{$makeSong.artist.trim() ? ` (${$makeSong.artist.trim()})` : ""}
                        </button>
                    </div>
                </div>
            {:else}
                <button type="submit" class="primary" disabled={!$makeSong.lyrics.trim()}>+ Save Song</button>
            {/if}
        </form>
    {:else if connected === false}
        <div class="help">
            <p><b>No AI is connected.</b></p>
            <p>Install Claude Code on this computer and sign in, then connect it here or in Settings &gt; Connection.</p>
            {#if found}
                <button type="button" class="primary" on:click={connect}>Connect Claude Code</button>
            {:else}
                <p class="dim">Claude Code was not found on this computer.</p>
                <button type="button" on:click={checkConnection}>Check again</button>
            {/if}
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
            <div class="matches">
                <button type="button" class="primary" on:click={approve}>Approve and save</button>
                <button type="button" on:click={() => ($makeSong.draft = null)}>Discard</button>
                <span class="dim">Check the words against the source before you approve.</span>
            </div>
        {/if}
    {/if}
</section>

<style>
    section {
        display: flex;
        flex-direction: column;
        gap: 10px;
        margin: 10px;
        padding: 12px 14px;
        max-height: 82%;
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
    .row-2 {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
    }
    form:not(.ask) {
        display: flex;
        flex-direction: column;
        gap: 8px;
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
    .error {
        color: #ff8787;
        font-size: 12px;
        margin: 0;
    }
    .yt-results {
        display: flex;
        flex-direction: column;
        gap: 6px;
        max-height: 220px;
        overflow-y: auto;
    }
    .yt-card {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 6px 8px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-darker);
    }
    .yt-card img {
        width: 72px;
        height: 40px;
        object-fit: cover;
        border-radius: 4px;
        flex-shrink: 0;
    }
    .yt-meta {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
    }
    .yt-title {
        font-size: 12.5px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .yt-actions {
        display: flex;
        gap: 6px;
        flex-shrink: 0;
    }
    .sections-bar {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        font-size: 11.5px;
        color: var(--text-muted);
        padding: 4px 8px;
        border-radius: 6px;
        background: var(--primary-darker);
    }
    .compare-box {
        border: 1px solid var(--secondary);
        border-radius: 8px;
        padding: 10px;
        background: var(--primary-darker);
        display: flex;
        flex-direction: column;
        gap: 8px;
    }
    .compare-head {
        display: flex;
        flex-direction: column;
        gap: 2px;
    }
    .compare-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
    }
    .compare-col {
        border: 1px solid var(--line);
        border-radius: 6px;
        padding: 8px;
        background: var(--primary);
        display: flex;
        flex-direction: column;
        gap: 6px;
    }
    .compare-lbl {
        font-size: 11px;
        font-weight: bold;
        text-transform: uppercase;
        color: var(--text-muted);
    }
    .compare-item {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 12px;
    }
    .first-line {
        font-size: 11.5px;
        color: var(--text-muted);
    }
    .slides {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
        gap: 8px;
    }
    .slide {
        padding: 8px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-darker);
    }
    .lines {
        font-size: 12px;
        line-height: 1.35;
    }
    small {
        display: block;
        margin-top: 6px;
        color: var(--text-muted);
        font-size: 11px;
    }
</style>
