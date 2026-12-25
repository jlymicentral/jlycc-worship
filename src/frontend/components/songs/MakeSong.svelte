<script lang="ts">
    import { onMount } from "svelte"
    import { Main } from "../../../types/IPC/Main"
    import { convertText } from "../../converters/txt"
    import { requestMain, sendMain } from "../../IPC/main"
    import { activeShow, categories, shows } from "../../stores"
    import { connectAiCli } from "../../utils/aiCli"
    import { approveDraft, findOnWeb, type SongDraft } from "../../utils/aiSong"
    import { songList } from "../../utils/songs"
    import { makingSong } from "./songsView"

    let tab: "create" | "ai" = "create"
    let title = ""
    let lyrics = ""

    function create() {
        if (!lyrics.trim()) return
        const made = convertText({ name: title.trim(), text: lyrics, category: "song" }) as { id: string }
        done(made.id)
    }

    let connected: boolean | null = null
    let found = false
    let query = ""
    let matches: { id: string; name: string }[] = []
    let searching = false
    let error = ""
    let draft: SongDraft | null = null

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
        if (!query.trim()) return
        draft = null
        error = ""
        matches = songList($shows, $categories, "all", query)
        if (!matches.length) searchWeb()
    }

    async function searchWeb() {
        searching = true
        matches = []
        error = ""
        const result = await findOnWeb(query.trim())
        searching = false
        draft = result.draft || null
        error = result.error || ""
    }

    $: preview = draft ? (Object.values(draft.show.layouts)[0]?.slides || []).flatMap((a) => [a.id, ...(draft!.show.slides[a.id]?.children || [])]).map((id) => draft!.show.slides[id]) : []

    function approve() {
        if (!draft) return
        const made = approveDraft(draft) as { id: string }
        done(made.id)
    }

    function done(id: string) {
        activeShow.set({ id, type: "show" })
        makingSong.set(false)
    }
</script>

<section aria-label="Gumawa ng kanta">
    <header>
        <b>Gumawa ng kanta</b>
        <span class="dim">2 lines per slide, Montserrat Bold</span>
        <div class="tabs">
            <button type="button" class:active={tab === "create"} on:click={() => (tab = "create")}>Create</button>
            <button type="button" class:active={tab === "ai"} on:click={() => (tab = "ai")}>Use AI</button>
            <button type="button" aria-label="Close" on:click={() => makingSong.set(false)}>×</button>
        </div>
    </header>

    {#if tab === "create"}
        <form on:submit|preventDefault={create}>
            <input class="edit" placeholder="Song title" aria-label="Song title" bind:value={title} />
            <textarea class="edit" rows="6" placeholder="Paste lyrics. Use [Verse] and [Chorus]; they are split to 2 lines." aria-label="Lyrics" bind:value={lyrics} />
            <button type="submit" class="primary" disabled={!lyrics.trim()}>+ Create Song</button>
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
            <input class="edit" placeholder="Song title (and singer)" aria-label="Song to find" bind:value={query} />
            <button type="submit" class="primary" disabled={searching || !query.trim()}>Find song</button>
        </form>

        {#if searching}
            <p class="dim" role="status">Claude is searching the web. Nothing is saved yet.</p>
        {:else if matches.length}
            <p>Already in your library:</p>
            <div class="matches">
                {#each matches.slice(0, 8) as match}
                    <button type="button" on:click={() => done(match.id)}>{match.name}</button>
                {/each}
                <button type="button" on:click={searchWeb}>Search the web anyway</button>
            </div>
        {:else if error}
            <p class="error" role="alert">{error}</p>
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
                <button type="button" on:click={() => (draft = null)}>Discard</button>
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
        max-height: 75%;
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
        padding: 7px 12px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-lighter);
        color: var(--text);
        font: inherit;
        font-weight: bold;
        cursor: pointer;
    }
    button:disabled {
        opacity: 0.45;
        cursor: default;
    }
    .tabs button.active,
    .primary {
        background: var(--secondary);
        border-color: var(--secondary);
        color: var(--textInvert);
    }
    form:not(.ask) .primary {
        align-self: flex-end;
    }
    .dim {
        color: var(--text-muted);
    }
    .error {
        color: var(--danger);
    }
    .help {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 6px;
    }
    a {
        color: var(--secondary);
        user-select: text;
        word-break: break-all;
    }
    .slides {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
        gap: 8px;
    }
    .slide {
        display: flex;
        flex-direction: column;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        overflow: hidden;
    }
    .lines {
        display: flex;
        flex-direction: column;
        justify-content: center;
        aspect-ratio: 16 / 9;
        padding: 6px;
        background: #000;
        font-family: "Montserrat", sans-serif;
        font-weight: bold;
        font-size: 13px;
        text-align: center;
    }
    small {
        padding: 3px 8px;
        color: var(--text-muted);
    }
</style>
