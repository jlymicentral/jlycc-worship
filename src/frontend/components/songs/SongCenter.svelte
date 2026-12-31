<script lang="ts">
    import { activeEdit, activePage, activePopup, activeProject, activeShow, outLocked, projects, shows, showsCache } from "../../stores"
    import { newToast } from "../../utils/common"
    import { ACTIONS } from "../../utils/keymap"
    import { keyTip } from "../../utils/keytips"
    import { history } from "../helpers/history"
    import { startShow } from "../helpers/showActions"
    import Layouts from "../slide/Layouts.svelte"
    import Slides from "../show/Slides.svelte"
    import MakeSong from "./MakeSong.svelte"
    import SongYtRef from "./SongYtRef.svelte"
    import SongAudio from "./SongAudio.svelte"
    import { openSongStyle } from "./lineUp"
    import { makingSong } from "./songsView"

    let ytRefComp: SongYtRef | null = null

    $: id = !$activeShow?.type || $activeShow.type === "show" ? $activeShow?.id || "" : ""
    $: song = $shows[id]
    $: meta = $showsCache[id]?.meta

    function addToService() {
        if (!$activeProject) return newToast("Choose a service first (top bar).")
        history({ id: "UPDATE", newData: { key: "shows", data: [...($projects[$activeProject]?.shows || []), { id }] }, oldData: { id: $activeProject }, location: { page: "show", id: "project_ref" } })
        newToast(`Added to the service: ${song?.name}`)
    }

    function edit() {
        activeEdit.set({ type: "show", slide: 0, items: [], showId: id })
        activePage.set("edit")
    }
</script>

<div class="center">
    <div class="head">
        <b class="title">{song?.name || "Choose a song"}</b>
        {#if meta?.author}<span class="pill">{meta.author}</span>{/if}
        {#if song}
            <div class="actions">
                <button type="button" on:click={addToService}>+ Add to Service</button>
                <button
                    type="button"
                    class="golive"
                    data-title={keyTip("Go Live / Next Slide", ACTIONS.goLive.def)}
                    disabled={$outLocked}
                    on:click={() => {
                        ytRefComp?.stopPreview()
                        startShow(id)
                    }}>&#9654; Go Live</button
                >
                <button type="button" on:click={edit}>Edit</button>
                <button type="button" data-testid="open-song-style" on:click={() => openSongStyle(id)}>Style and animation</button>
            </div>
        {/if}
    </div>

    {#if song && !$makingSong}
        <SongYtRef bind:this={ytRefComp} showId={id} />
        <!-- not under the lyrics popup, which has its own player -->
        {#if $activePopup !== "song_lyrics"}<div class="reference"><SongAudio audio={$showsCache[id]?.referenceAudio} /></div>{/if}
    {/if}

    {#if $makingSong}
        <MakeSong />
    {/if}

    <div class="slides">
        {#if song}
            <Slides showId={id} />
            <Layouts />
        {:else if !$makingSong}
            <p>Pick a song on the left, or press "New song".</p>
        {/if}
    </div>
</div>

<style>
    .reference:not(:empty) {
        padding: 6px 14px;
        background: var(--primary);
    }
    .center {
        display: flex;
        flex-direction: column;
        height: 100%;
        overflow: hidden;
        background: var(--primary-darkest);
    }
    .head {
        display: flex;
        align-items: center;
        gap: 10px;
        min-height: 52px;
        padding: 0 14px;
        background: var(--primary-darker);
        border-bottom: 1px solid var(--line);
    }
    .title {
        font-size: 16px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .pill {
        padding: 2px 10px;
        border: 1px solid var(--line);
        border-radius: 99px;
        font-size: 12px;
        color: var(--text-muted);
        white-space: nowrap;
    }
    .actions {
        display: flex;
        gap: 6px;
        margin-left: auto;
    }
    button {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 7px 12px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-lighter);
        color: var(--text);
        font: inherit;
        font-size: 13px;
        font-weight: bold;
        white-space: nowrap;
        cursor: pointer;
    }
    .golive {
        background: var(--live);
        border-color: var(--live);
        color: #06210f;
    }
    button:disabled {
        opacity: 0.45;
    }
    .slides {
        flex: 1;
        display: flex;
        flex-direction: column;
        overflow: hidden;
    }
    p {
        padding: 20px;
        color: var(--text-muted);
    }
</style>
