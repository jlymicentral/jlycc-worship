<script lang="ts">
    // Settings of the selected song. Only what the app already stores; title is renamed from the list's menu.
    import { activePopup, activeShow, categories, shows, showsCache, templates } from "../../stores"
    import { translateText } from "../../utils/language"
    import { history } from "../helpers/history"

    export let library = false // the Songs tab also edits the song's details

    $: id = !$activeShow?.type || $activeShow.type === "show" ? $activeShow?.id || "" : ""
    $: show = $showsCache[id]

    function set(key: "meta" | "category" | "locked", value: any) {
        const changed = { ...show, [key]: value, timestamps: { ...show.timestamps, modified: Date.now() } }
        showsCache.update((a) => ({ ...a, [id]: changed }))
        if (key !== "meta") shows.update((a) => ({ ...a, [id]: { ...a[id], [key]: value } }))
    }

    const meta = (key: string, e: Event) => set("meta", { ...show.meta, [key]: (e.target as HTMLInputElement).value })

    const applyTemplate = (e: Event) => history({ id: "TEMPLATE", newData: { id: (e.target as HTMLSelectElement).value, data: { createItems: true } }, location: { page: "none", override: "show#" + id } })
</script>

{#if show}
    <section aria-label="Selected song settings">
        <h3>{library ? "Selected song" : "Selected item"} <span>{show.name}</span></h3>

        {#if library}
            <label>Author<input class="edit" value={show.meta?.author || ""} disabled={show.locked} on:change={(e) => meta("author", e)} /></label>
            <label>CCLI<input class="edit" value={show.meta?.CCLI || ""} disabled={show.locked} on:change={(e) => meta("CCLI", e)} /></label>
            <label>
                Category
                <select value={show.category || ""} disabled={show.locked} on:change={(e) => set("category", e.currentTarget.value || null)}>
                    <option value="">None</option>
                    {#each Object.entries($categories) as [categoryId, c]}
                        <option value={categoryId}>{c.default ? translateText(c.name) : c.name}</option>
                    {/each}
                </select>
            </label>
        {/if}

        <label>
            Slide template
            <select value={show.settings?.template || ""} disabled={show.locked} on:change={applyTemplate}>
                <option value="">None</option>
                {#each Object.entries($templates) as [templateId, t]}
                    <option value={templateId}>{t.name}</option>
                {/each}
            </select>
        </label>
        <button type="button" on:click={() => activePopup.set("transition")}>Transition...</button>
        <label class="row">Lock against edits<input type="checkbox" checked={!!show.locked} on:change={(e) => set("locked", e.currentTarget.checked)} /></label>
    </section>
{/if}

<style>
    section {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 10px 12px;
        max-height: 36%;
        overflow-y: auto;
        flex-shrink: 1;
        min-height: 80px;
        border-top: 1px solid var(--line);
        background: var(--primary);
        font-size: 13px;
    }
    h3 {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        margin: 0;
        font-size: 11px;
        text-transform: uppercase;
        color: var(--text-muted);
    }
    h3 span {
        color: var(--secondary);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    label {
        display: flex;
        flex-direction: column;
        gap: 4px;
        color: var(--text-muted);
        font-size: 12px;
    }
    label.row {
        flex-direction: row;
        justify-content: space-between;
        align-items: center;
    }
    input.edit,
    select,
    button {
        padding: 6px 8px;
        border: 1px solid var(--line);
        border-radius: var(--radius);
        background: var(--primary-darker);
        color: var(--text);
        font: inherit;
        font-size: 13px;
    }
    button {
        cursor: pointer;
        background: var(--primary-lighter);
    }
</style>
