<script lang="ts">
    import { Main } from "../../../types/IPC/Main"
    import { requestMain, sendMain } from "../../IPC/main"
    import { showsCache } from "../../stores"
    import { addRehearsalLink, buildStoredSongYtRef, readRehearsalLinks, readSongYtRef, removeRehearsalLink, type RehearsalLink } from "../../utils/songYtRef"
    import { history } from "../helpers/history"
    import type { YtSearchItem } from "./songsView"

    export let showId: string
    export let songTitle: string

    let searching = false
    let searchError = ""
    let candidates: YtSearchItem[] = []
    let newLinkUrl = ""
    let linkError = ""

    $: showObj = $showsCache[showId]
    $: savedRef = readSongYtRef(showObj)
    $: rehearsalLinks = readRehearsalLinks(showObj as any)

    $: if (showId) {
        candidates = []
        searchError = ""
        newLinkUrl = ""
        linkError = ""
    }

    function saveRehearsalLinks(next: RehearsalLink[]) {
        if (!showId || !$showsCache[showId]) return
        history({
            id: "UPDATE",
            newData: { key: "rehearsalLinks", data: next },
            oldData: { id: showId },
            location: { page: "show", id: "show_key" }
        })
    }

    function handleAddLink() {
        const next = addRehearsalLink(rehearsalLinks, newLinkUrl)
        if (!next) {
            linkError = "Enter a valid http:// or https:// URL (YouTube, MP3, etc.)."
            return
        }
        linkError = ""
        newLinkUrl = ""
        saveRehearsalLinks(next)
    }

    // Stored on top-level show.youtubeRef (NEVER show.meta, so it never prints on program output)
    function saveRef(ref: { url: string; title?: string; channel?: string; confirmed: boolean } | null) {
        if (!showId || !$showsCache[showId]) return
        const stored = buildStoredSongYtRef(ref)
        history({
            id: "UPDATE",
            newData: { key: "youtubeRef", data: stored },
            oldData: { id: showId },
            location: { page: "show", id: "show_key" }
        })
    }

    async function findReference() {
        if (!songTitle || searching) return
        searching = true
        searchError = ""
        candidates = []
        try {
            const res = await requestMain(Main.YT_SEARCH_SONGS, { query: `${songTitle} worship song` }, undefined, 20000)
            if (!res?.ok || !res.results?.length) {
                searchError = res?.error || "No YouTube reference found."
                return
            }
            candidates = res.results.slice(0, 4)
        } finally {
            searching = false
        }
    }

    function confirmCandidate(item: YtSearchItem, confirmed: boolean) {
        saveRef({ url: item.url, title: item.title, channel: item.channel, confirmed })
        candidates = []
    }

    function confirmSaved() {
        if (savedRef) saveRef({ url: savedRef.url, title: savedRef.title, channel: savedRef.channel, confirmed: true })
    }

    function openInBrowser(url: string) {
        if (url) sendMain(Main.URL, url)
    }

    export function stopPreview() {}
</script>

<div class="yt-ref-bar" data-testid="song-yt-ref">
    <div class="yt-ref-row">
        <span class="yt-label">YouTube Reference:</span>
        {#if savedRef}
            <span class="yt-info" title={savedRef.url}>
                <strong>{savedRef.title || savedRef.videoId}</strong>
                {#if savedRef.channel}<span class="dim"> · {savedRef.channel}</span>{/if}
            </span>
            {#if savedRef.confirmed}
                <span class="badge ok">Confirmed</span>
            {:else}
                <span class="badge unconfirmed">Unconfirmed suggestion</span>
                <button type="button" class="btn ok-btn" on:click={confirmSaved}>Confirm</button>
            {/if}
            <button type="button" class="btn" on:click={() => savedRef && openInBrowser(savedRef.url)}>Open in browser</button>
            <button type="button" class="btn" on:click={findReference} disabled={searching}>{searching ? "Searching…" : "Change"}</button>
            <button type="button" class="btn" on:click={() => saveRef(null)} title="Remove reference">×</button>
        {:else}
            <span class="dim">None</span>
            <button type="button" class="btn" on:click={findReference} disabled={searching || !songTitle}>
                {searching ? "Searching…" : "Find reference"}
            </button>
        {/if}
    </div>

    {#if searchError}
        <div class="yt-err">{searchError}</div>
    {/if}

    <div class="yt-ref-row" data-testid="song-rehearsal-links" style="margin-top: 4px;">
        <span class="yt-label">Rehearsal links:</span>
        {#each rehearsalLinks as link, i (link.url)}
            <button type="button" class="btn" title={link.url} on:click={() => openInBrowser(link.url)}>{link.label}</button>
            <button type="button" class="btn" aria-label={`Remove ${link.label}`} on:click={() => saveRehearsalLinks(removeRehearsalLink(rehearsalLinks, i))}>×</button>
        {/each}
        <input
            type="url"
            class="btn"
            style="min-width: 170px; max-width: 240px; cursor: text;"
            placeholder="Paste YouTube or MP3 URL…"
            aria-label="Rehearsal link URL"
            bind:value={newLinkUrl}
            on:keydown={(e) => e.key === "Enter" && handleAddLink()}
        />
        <button type="button" class="btn" on:click={handleAddLink}>+ Add link</button>
    </div>
    {#if linkError}
        <div class="yt-err">{linkError}</div>
    {/if}

    {#if candidates.length}
        <div class="yt-candidates">
            {#each candidates as item (item.videoId)}
                <div class="cand">
                    <span class="cand-title"><strong>{item.title}</strong> <span class="dim">· {item.channel} ({item.duration})</span></span>
                    <div class="cand-btns">
                        <button type="button" class="btn" on:click={() => openInBrowser(item.url)}>Open in browser</button>
                        <button type="button" class="btn" on:click={() => confirmCandidate(item, false)}>Save suggestion</button>
                        <button type="button" class="btn ok-btn" on:click={() => confirmCandidate(item, true)}>Confirm</button>
                    </div>
                </div>
            {/each}
        </div>
    {/if}
</div>

<style>
    .yt-ref-bar {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 7px 14px;
        background: var(--primary);
        border-bottom: 1px solid var(--line);
        font-size: 12px;
    }
    .yt-ref-row {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
    }
    .yt-label { font-weight: 700; opacity: 0.8; }
    .yt-info { max-width: 360px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .dim { opacity: 0.7; }
    .badge {
        font-size: 10.5px;
        font-weight: 700;
        padding: 1px 6px;
        border-radius: 999px;
    }
    .badge.ok { background: rgba(34, 197, 94, 0.16); color: #86efac; border: 1px solid #166534; }
    .badge.unconfirmed { background: rgba(234, 179, 8, 0.16); color: #fde047; border: 1px solid #854d0e; }
    .btn {
        height: 24px;
        padding: 0 8px;
        border-radius: 4px;
        border: 1px solid var(--line);
        background: var(--primary-lighter);
        color: var(--text);
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
    }
    .btn.ok-btn { background: #1d7a43; border-color: #22c55e; color: #fff; }
    .btn:disabled { opacity: 0.45; cursor: default; }
    .yt-err { color: #fca5a5; font-size: 11.5px; }
    .yt-candidates { display: flex; flex-direction: column; gap: 4px; padding-top: 4px; }
    .cand { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; padding: 4px 6px; border-radius: 5px; background: var(--primary-darker); }
    .cand-title { flex: 1; min-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .cand-btns { display: flex; gap: 4px; }
</style>
