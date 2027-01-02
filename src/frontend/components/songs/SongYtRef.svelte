<script lang="ts">
    import { Main } from "../../../types/IPC/Main"
    import { sendMain } from "../../IPC/main"
    import { showsCache } from "../../stores"
    import { addRehearsalLink, readRehearsalLinks, removeRehearsalLink, type RehearsalLink } from "../../utils/songYtRef"
    import { history } from "../helpers/history"

    export let showId: string

    let newLinkUrl = ""
    let linkError = ""

    $: showObj = $showsCache[showId]
    $: rehearsalLinks = readRehearsalLinks(showObj as any)

    $: if (showId) {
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
            linkError = "Enter a valid http:// or https:// URL (MP3 page, etc.)."
            return
        }
        linkError = ""
        newLinkUrl = ""
        saveRehearsalLinks(next)
    }

    function openInBrowser(url: string) {
        if (url) sendMain(Main.URL, url)
    }

    export function stopPreview() {}
</script>

<!-- songs only: scripture shows carry a reference -->
{#if !showObj?.reference}
    <div class="yt-ref-bar" data-testid="song-yt-ref">
        <div class="yt-ref-row" data-testid="song-rehearsal-links">
            <span class="yt-label">Rehearsal links:</span>
            {#each rehearsalLinks as link, i (link.url)}
                <button type="button" class="btn" title={link.url} on:click={() => openInBrowser(link.url)}>{link.label}</button>
                <button type="button" class="btn" aria-label={`Remove ${link.label}`} on:click={() => saveRehearsalLinks(removeRehearsalLink(rehearsalLinks, i))}>×</button>
            {/each}
            <input type="url" class="btn yt-input" placeholder="Paste a rehearsal link (web address)…" aria-label="Rehearsal link URL" bind:value={newLinkUrl} on:keydown={(e) => e.key === "Enter" && handleAddLink()} />
            <button type="button" class="btn yt-btn" on:click={handleAddLink}>+ Add link</button>
            <slot />
        </div>
        {#if linkError}
            <div class="yt-err">{linkError}</div>
        {/if}
    </div>
{/if}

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
        flex-wrap: nowrap;
        min-width: 0;
    }
    .yt-label {
        font-weight: 700;
        opacity: 0.8;
        white-space: nowrap;
        flex-shrink: 0;
    }
    .yt-input {
        flex: 1 1 0;
        min-width: 0;
        max-width: 240px;
        cursor: text;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .yt-btn {
        white-space: nowrap;
        flex-shrink: 0;
    }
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
    .btn:disabled {
        opacity: 0.45;
        cursor: default;
    }
    .yt-err {
        color: #fca5a5;
        font-size: 11.5px;
    }
</style>
