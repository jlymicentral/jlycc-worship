<script lang="ts">
    import { Main } from "../../../types/IPC/Main"
    import { requestMain } from "../../IPC/main"
    import { outputs, showsCache } from "../../stores"
    import { buildMutedEmbedUrl, readSongYtRef, writeSongYtRefMeta } from "../../utils/songYtRef"
    import { history } from "../helpers/history"
    import type { YtSearchItem } from "./songsView"

    export let showId: string
    export let songTitle: string

    let searching = false
    let searchError = ""
    let candidates: YtSearchItem[] = []
    let previewVideoId = ""
    let lastLiveSig = ""

    $: meta = $showsCache[showId]?.meta
    $: savedRef = readSongYtRef(meta)

    // Reset preview and candidates when switching songs
    $: if (showId) {
        previewVideoId = ""
        candidates = []
        searchError = ""
    }

    // Stop operator preview immediately whenever ANY audience output goes live or changes slide
    $: {
        const first: any = Object.values($outputs).find((o: any) => o?.enabled && !o?.stageOutput)
        const slide = first?.out?.slide
        const sig = slide ? `${slide.id}|${slide.layout}|${slide.index}` : ""
        if (sig && sig !== lastLiveSig) {
            lastLiveSig = sig
            previewVideoId = ""
        }
    }

    export function stopPreview() {
        previewVideoId = ""
    }

    function saveRef(ref: { url: string; title?: string; channel?: string; confirmed: boolean } | null) {
        if (!showId || !$showsCache[showId]) return
        const nextMeta = writeSongYtRefMeta($showsCache[showId].meta, ref)
        history({
            id: "UPDATE",
            newData: { key: "meta", data: nextMeta },
            oldData: { id: showId },
            location: { page: "show", id: "show_key" }
        })
        if (!ref) previewVideoId = ""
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

    function togglePreview(videoId: string) {
        previewVideoId = previewVideoId === videoId ? "" : videoId
    }

    function confirmSaved() {
        if (savedRef) saveRef({ url: savedRef.url, title: savedRef.title, channel: savedRef.channel, confirmed: true })
    }

    function toggleSavedPreview() {
        if (savedRef) togglePreview(savedRef.videoId)
    }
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
            <button type="button" class="btn" on:click={toggleSavedPreview}>
                {previewVideoId === savedRef.videoId ? "Close preview" : "Preview (muted)"}
            </button>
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

    {#if candidates.length}
        <div class="yt-candidates">
            {#each candidates as item (item.videoId)}
                <div class="cand">
                    <span class="cand-title"><strong>{item.title}</strong> <span class="dim">· {item.channel} ({item.duration})</span></span>
                    <div class="cand-btns">
                        <button type="button" class="btn" on:click={() => togglePreview(item.videoId)}>
                            {previewVideoId === item.videoId ? "Hide" : "Preview (muted)"}
                        </button>
                        <button type="button" class="btn" on:click={() => confirmCandidate(item, false)}>Save suggestion</button>
                        <button type="button" class="btn ok-btn" on:click={() => confirmCandidate(item, true)}>Confirm</button>
                    </div>
                </div>
            {/each}
        </div>
    {/if}

    {#if previewVideoId}
        <div class="yt-player" data-testid="song-yt-muted-player">
            <div class="yt-player-head">
                <span>Operator-only preview · Strictly muted (never routed to PA / projector / stage / stream) · Stops on Go Live</span>
                <button type="button" class="btn" on:click={stopPreview}>Stop</button>
            </div>
            <iframe
                title="Operator muted YouTube reference preview"
                src={buildMutedEmbedUrl(previewVideoId)}
                frameborder="0"
                allow="encrypted-media"
                referrerpolicy="no-referrer"
            />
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
    .yt-player { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; padding: 6px; border-radius: 6px; background: var(--primary-darkest); border: 1px solid var(--line); }
    .yt-player-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11px; opacity: 0.8; }
    iframe { width: 320px; max-width: 100%; height: 180px; border-radius: 4px; background: #000; }
</style>
