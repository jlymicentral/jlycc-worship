<script lang="ts">
    import { activePage, settingsTab } from "../../stores"
    import { loadUpcomingProgrammes, openProgrammeAsService } from "../../utils/programmeStore"
    import type { MissingProgrammeSong, RemoteProgramme } from "../../utils/programme"

    export let open = false

    let loading = false
    let hasLoaded = false // one automatic load per opening; an empty list is an answer too
    let error = ""
    let programmes: RemoteProgramme[] = []
    let loadedTitle = ""
    let missingSongs: MissingProgrammeSong[] = []

    async function refresh() {
        hasLoaded = true
        loading = true
        error = ""
        loadedTitle = ""
        missingSongs = []
        const res = await loadUpcomingProgrammes()
        loading = false
        if (!res.ok) {
            error = res.error
            programmes = []
            return
        }
        programmes = res.programmes
    }

    $: if (!open) hasLoaded = false
    else if (!hasLoaded) void refresh()

    function pick(prog: RemoteProgramme) {
        const result = openProgrammeAsService(prog)
        loadedTitle = prog.date ? `${prog.title} (${prog.date})` : prog.title
        missingSongs = result.missingSongs
        if (!missingSongs.length) {
            close()
        }
    }

    function close() {
        open = false
        loadedTitle = ""
        missingSongs = []
        error = ""
    }

    function openShareSettings() {
        close()
        settingsTab.set("share")
        activePage.set("settings")
    }

    // ahead of the app's shortcuts (as in HelpGuide): Esc must close the popup, never clear the live screen
    function keydown(e: KeyboardEvent) {
        if (!open || e.key !== "Escape") return
        e.preventDefault()
        e.stopImmediatePropagation()
        close()
    }
</script>

<svelte:window on:keydown|capture={keydown} />

{#if open}
    <div class="backdrop" role="presentation" on:click|self={close}>
        <section class="modal" aria-label="Open programme">
            <header>
                <b>Open programme</b>
                <div class="actions">
                    <button type="button" on:click={refresh} disabled={loading}>Refresh</button>
                    <button type="button" aria-label="Close" on:click={close}>×</button>
                </div>
            </header>

            {#if loadedTitle}
                <div class="loaded">
                    <p><b>Loaded:</b> {loadedTitle}</p>
                    {#if missingSongs.length}
                        <p class="warn">Missing songs (not in your library — nothing was invented):</p>
                        <ul>
                            {#each missingSongs as song}
                                <li>
                                    <b>{song.title}</b>
                                    {#if song.key}<span class="pill">Key {song.key}</span>{/if}
                                    {#if song.leader}<span class="dim"> · {song.leader}</span>{/if}
                                </li>
                            {/each}
                        </ul>
                    {/if}
                    <button type="button" class="primary" on:click={close}>Done</button>
                </div>
            {:else if loading}
                <p class="dim" role="status">Loading upcoming programmes...</p>
            {:else if error}
                <p class="error" role="alert">{error}</p>
                {#if error.toLowerCase().includes("api key") || error.toLowerCase().includes("device key")}
                    <button type="button" class="primary" on:click={openShareSettings}>Open Settings</button>
                {/if}
            {:else if !programmes.length}
                <p class="dim">No upcoming programmes found for this church.</p>
            {:else}
                <div class="list">
                    {#each programmes as prog (prog.id)}
                        <button type="button" class="item" on:click={() => pick(prog)}>
                            <span class="title">{prog.title}</span>
                            <span class="meta">{prog.date} · {prog.items.length} item{prog.items.length === 1 ? "" : "s"}</span>
                        </button>
                    {/each}
                </div>
            {/if}
        </section>
    </div>
{/if}

<style>
    .backdrop {
        position: fixed;
        inset: 0;
        z-index: 4000; /* over the programme window */
        display: flex;
        align-items: center;
        justify-content: center;
        background: rgba(0, 0, 0, 0.65);
        padding: 16px;
    }
    .modal {
        width: min(520px, 95vw);
        max-height: 80vh;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding: 16px;
        border: 1px solid var(--line-strong);
        border-radius: 10px;
        background: var(--primary);
        color: var(--text);
    }
    header,
    .actions {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
    }
    .list {
        display: flex;
        flex-direction: column;
        gap: 6px;
    }
    button {
        padding: 7px 12px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-lighter);
        color: var(--text);
        font: inherit;
        font-size: 13px;
        font-weight: bold;
        cursor: pointer;
    }
    button.primary {
        background: var(--secondary);
        border-color: var(--secondary);
        color: var(--textInvert);
        align-self: flex-end;
    }
    button.item {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 2px;
        text-align: left;
        padding: 10px 12px;
    }
    button.item:hover {
        border-color: var(--secondary);
    }
    .meta,
    .dim {
        color: var(--text-muted);
        font-weight: normal;
        font-size: 12px;
    }
    .error {
        color: var(--danger);
    }
    .warn {
        color: var(--secondary);
        font-weight: bold;
    }
    .loaded {
        display: flex;
        flex-direction: column;
        gap: 8px;
    }
    ul {
        margin: 0;
        padding-left: 18px;
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 13px;
    }
    .pill {
        margin-left: 6px;
        padding: 1px 6px;
        border: 1px solid var(--line);
        border-radius: 99px;
        font-size: 11px;
        color: var(--secondary);
    }
</style>
